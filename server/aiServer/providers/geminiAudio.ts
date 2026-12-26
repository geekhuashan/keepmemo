import fs from 'fs';
import path from 'path';
import { fetchWithProxy } from '@server/lib/proxy';

export interface GeminiDiarizedSegment {
  speaker: string;
  timestamp: string;
  content: string;
}

export interface GeminiAudioChapter {
  timestamp: string;
  heading: string;
  summary: string;
}

export interface GeminiAudioAnalysis {
  recordingType: 'quick_memo' | 'meeting';
  speakerCount: number;
  title: string;
  polishedNote: string;
  chapters: GeminiAudioChapter[];
  todos: string[];
  highlights: string[];
  segments: GeminiDiarizedSegment[];
}

export interface GeminiTranscriptionResult {
  transcript: string;
  noteMarkdown: string;
  segments: GeminiDiarizedSegment[];
  resolvedModel: string;
}

const INLINE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB inline threshold; larger files use Gemini Files API
const SPEAKER_BADGES = ['🟢', '🟣', '🔵', '🟡', '🟠', '🔴'];

const LEGACY_GEMINI_PREFIXES = ['gemini-1.5', 'gemini-2.0', 'gemini-2.5', 'gemini-pro', 'gemini-4-argon'];

export function resolveGeminiAudioModel(modelKey?: string): string {
  const cleaned = (modelKey || '').trim().replace(/^models\//, '');
  if (!cleaned) return 'gemini-helium';
  if (LEGACY_GEMINI_PREFIXES.some(prefix => cleaned.toLowerCase().startsWith(prefix))) {
    return 'gemini-helium';
  }
  return cleaned;
}

export function detectAudioMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp3':
      return 'audio/mp3';
    case '.m4a':
    case '.mp4':
      return 'audio/m4a';
    case '.wav':
      return 'audio/wav';
    case '.aac':
      return 'audio/aac';
    case '.ogg':
      return 'audio/ogg';
    case '.opus':
      return 'audio/opus';
    case '.flac':
      return 'audio/flac';
    case '.webm':
      return 'audio/webm';
    case '.aiff':
    case '.aif':
      return 'audio/aiff';
    default:
      return 'audio/mp3';
  }
}

const AUDIO_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    recordingType: {
      type: 'string',
      enum: ['quick_memo', 'meeting'],
    },
    speakerCount: {
      type: 'integer',
    },
    title: {
      type: 'string',
    },
    polishedNote: {
      type: 'string',
    },
    chapters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          timestamp: { type: 'string' },
          heading: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['timestamp', 'heading', 'summary'],
      },
    },
    todos: {
      type: 'array',
      items: { type: 'string' },
    },
    highlights: {
      type: 'array',
      items: { type: 'string' },
    },
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          speaker: { type: 'string' },
          timestamp: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['speaker', 'timestamp', 'content'],
      },
    },
  },
  required: [
    'recordingType',
    'speakerCount',
    'title',
    'polishedNote',
    'chapters',
    'todos',
    'highlights',
    'segments',
  ],
};

const AUDIO_SYSTEM_PROMPT = `你是一位专业的个人语音笔记与多人会议转写助手（类似“得到大脑”录音笔记标准）。请仔细聆听整段音频并一次性输出符合 JSON Schema 的结构化结果：

1. 说话人识别（Speaker Diarization）与完整逐字稿（segments）：
   - 根据音色、音高、语速与对话轮次准确区分每一位不同的说话人。
   - 若对话中能明确听出说话人的名字或称呼（如“花衫”），将 speaker 标为“说话人1 (花衫)”；否则统一标为“说话人1”、“说话人2”……；若全程只有 1 人独白，speakerCount 填 1，speaker 统一填“说话人1”。
   - timestamp 使用起始时间“MM:SS”（若超过 1 小时则用“HH:MM:SS”）。
   - content 保留说话人的完整原话（加上正确标点，不要漏掉重要数字、专有名词和细节）。

2. 智能判定录音类型（recordingType）：
   - 若为单人短语音随手记/独白（通常 1 人且在 3 分钟以内，无复杂多议题讨论），设为 "quick_memo"：
     - polishedNote：在完全保留第一人称语气和全部原意的前提下，去除“嗯、啊、那个、就是说”等口语赘词与重复，整理成自然流畅、分段清晰的书面笔记正文。
     - chapters 可留空数组 []；若录音中明确提到待办则填入 todos，否则留空 []。
   - 若为多人对话、会议讨论、访谈，或超过 3 分钟的长篇结构化录音，设为 "meeting"：
     - title：拟定一个准确精炼的中文标题（10~24 字）。
     - polishedNote：用 2~4 句话概括本次沟通/录音的核心背景与结论。
     - chapters：按讨论脉络提炼带起始时间戳（MM:SS）的章节要点（heading + summary）。
     - todos：提取明确的行动项/待办事项（指明负责人与事项，没有则留空 []）。
     - highlights：提炼有启发性的关键结论或金句（没有则留空 []）。`;

function normalizeTimestamp(ts: string): string {
  const cleaned = (ts || '').trim().replace(/^\[|\]$/g, '');
  if (!cleaned) return '00:00';
  return cleaned;
}

export function formatDiarizedTranscript(analysis: GeminiAudioAnalysis): string {
  const segments = Array.isArray(analysis.segments) ? analysis.segments.filter(s => s?.content?.trim()) : [];
  if (segments.length === 0) {
    return (analysis.polishedNote || '').trim();
  }

  const multiSpeaker = (analysis.speakerCount || 1) > 1 || new Set(segments.map(s => s.speaker)).size > 1;
  const speakerBadgeMap = new Map<string, string>();

  const getBadge = (speaker: string) => {
    if (!speakerBadgeMap.has(speaker)) {
      const idx = speakerBadgeMap.size % SPEAKER_BADGES.length;
      speakerBadgeMap.set(speaker, SPEAKER_BADGES[idx]!);
    }
    return speakerBadgeMap.get(speaker)!;
  };

  return segments
    .map(seg => {
      const ts = normalizeTimestamp(seg.timestamp);
      const text = seg.content.trim();
      if (multiSpeaker) {
        const spk = (seg.speaker || '说话人1').trim();
        return `${getBadge(spk)} ${spk} [${ts}]\n${text}`;
      }
      return `[${ts}] ${text}`;
    })
    .join('\n\n');
}

export function formatNoteMarkdown(analysis: GeminiAudioAnalysis): string {
  const isMeeting = analysis.recordingType === 'meeting' || (analysis.speakerCount || 1) > 1;

  if (!isMeeting) {
    const parts: string[] = [];
    const body = (analysis.polishedNote || '').trim() || formatDiarizedTranscript(analysis);
    if (body) parts.push(body);

    const todos = (analysis.todos || []).map(t => t.trim()).filter(Boolean);
    if (todos.length > 0) {
      parts.push('### 📋 待办事项\n\n' + todos.map(t => `- [ ] ${t}`).join('\n'));
    }

    parts.push('#语音/录音');
    return parts.join('\n\n').trim();
  }

  const sections: string[] = [];
  const title = (analysis.title || '').trim();
  if (title) {
    sections.push(`### ${title}`);
  }

  const summary = (analysis.polishedNote || '').trim();
  if (summary) {
    sections.push(summary);
  }

  const chapters = (analysis.chapters || []).filter(c => c?.heading?.trim() || c?.summary?.trim());
  if (chapters.length > 0) {
    const chapterLines = chapters.map(ch => {
      const ts = normalizeTimestamp(ch.timestamp);
      const heading = (ch.heading || '').trim();
      const desc = (ch.summary || '').trim();
      return `\`[${ts}]\` **${heading}**\n\n${desc}`.trim();
    });
    sections.push('### 📌 章节要点\n\n' + chapterLines.join('\n\n'));
  }

  const todos = (analysis.todos || []).map(t => t.trim()).filter(Boolean);
  if (todos.length > 0) {
    sections.push('### 📋 待办事项\n\n' + todos.map(t => `- [ ] ${t}`).join('\n'));
  }

  const highlights = (analysis.highlights || []).map(h => h.trim()).filter(Boolean);
  if (highlights.length > 0) {
    sections.push('### ✨ 关键结论与金句\n\n' + highlights.map(h => `- ${h}`).join('\n'));
  }

  sections.push('#语音/会议');
  return sections.join('\n\n').trim();
}

async function uploadFileToGemini(params: {
  baseUrl: string;
  apiKey: string;
  filePath: string;
  mimeType: string;
  fetchImpl: typeof fetch;
}): Promise<{ name: string; uri: string; mimeType: string }> {
  const { baseUrl, apiKey, filePath, mimeType, fetchImpl } = params;
  const buffer = await fs.promises.readFile(filePath);
  const displayName = path.basename(filePath);

  const startRes = await fetchImpl(`${baseUrl}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(buffer.byteLength),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
  });

  if (!startRes.ok) {
    const errText = await startRes.text();
    throw new Error(`Gemini Files upload init failed (${startRes.status}): ${errText.slice(0, 300)}`);
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Gemini Files upload did not return x-goog-upload-url');
  }

  const uploadRes = await fetchImpl(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(buffer.byteLength),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: buffer,
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Gemini Files upload transfer failed (${uploadRes.status}): ${errText.slice(0, 300)}`);
  }

  const filePayload = (await uploadRes.json()) as { file?: { name?: string; uri?: string; mimeType?: string; state?: string } };
  let fileInfo = filePayload.file;
  if (!fileInfo?.uri || !fileInfo?.name) {
    throw new Error('Gemini Files upload returned incomplete metadata');
  }

  // Poll briefly if file state is PROCESSING
  for (let attempt = 0; attempt < 30 && fileInfo.state === 'PROCESSING'; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const checkRes = await fetchImpl(`${baseUrl}/v1beta/${fileInfo.name}`, {
      headers: { 'x-goog-api-key': apiKey },
    });
    if (checkRes.ok) {
      const latest = (await checkRes.json()) as { name?: string; uri?: string; mimeType?: string; state?: string };
      if (latest?.uri) fileInfo = latest;
    }
  }

  if (fileInfo.state === 'FAILED') {
    throw new Error('Gemini Files audio processing failed');
  }

  return {
    name: fileInfo.name!,
    uri: fileInfo.uri!,
    mimeType: fileInfo.mimeType || mimeType,
  };
}

async function deleteGeminiFile(params: {
  baseUrl: string;
  apiKey: string;
  fileName: string;
  fetchImpl: typeof fetch;
}): Promise<void> {
  const { baseUrl, apiKey, fileName, fetchImpl } = params;
  try {
    await fetchImpl(`${baseUrl}/v1beta/${fileName}`, {
      method: 'DELETE',
      headers: { 'x-goog-api-key': apiKey },
    });
  } catch (err) {
    console.warn('Failed to delete temporary Gemini file:', fileName, err);
  }
}

function extractInteractionText(payload: any): string {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim();
  }
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  const textChunks: string[] = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item?.type === 'text' && typeof item.text === 'string') {
          textChunks.push(item.text);
        }
      }
    }
  }
  if (textChunks.length > 0) {
    return textChunks.join('').trim();
  }
  if (Array.isArray(payload?.outputs)) {
    return payload.outputs
      .filter((o: any) => o?.type === 'text' && typeof o.text === 'string')
      .map((o: any) => o.text)
      .join('')
      .trim();
  }
  return '';
}

export async function transcribeAudioWithGemini(params: {
  filePath: string;
  apiKey: string;
  baseURL?: string | null;
  modelKey?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<GeminiTranscriptionResult> {
  const { filePath, apiKey, baseURL, modelKey } = params;
  const fetchImpl = params.fetchImpl ?? (await fetchWithProxy());
  if (!apiKey) {
    throw new Error('Gemini API key is required for Gemini audio transcription');
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`Audio file not found: ${filePath}`);
  }

  const normalizedBase = (baseURL || 'https://generativelanguage.googleapis.com')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1(?:beta)?$/, '');
  const resolvedModel = resolveGeminiAudioModel(modelKey || undefined);
  const mimeType = detectAudioMimeType(filePath);
  const stat = await fs.promises.stat(filePath);

  let uploadedFileName: string | null = null;
  try {
    let audioPart: Record<string, string>;
    if (stat.size <= INLINE_MAX_BYTES) {
      const b64 = (await fs.promises.readFile(filePath)).toString('base64');
      audioPart = {
        type: 'audio',
        data: b64,
        mime_type: mimeType,
      };
    } else {
      const uploaded = await uploadFileToGemini({
        baseUrl: normalizedBase,
        apiKey,
        filePath,
        mimeType,
        fetchImpl,
      });
      uploadedFileName = uploaded.name;
      audioPart = {
        type: 'audio',
        uri: uploaded.uri,
        mime_type: uploaded.mimeType,
      };
    }

    // Dedicated speech-to-text fallback if user explicitly selected gemini-transcribe-1
    if (resolvedModel.includes('transcribe')) {
      const transcribeBody = {
        model: resolvedModel,
        store: false,
        input: [audioPart],
        generation_config: {
          transcription_config: {
            mode: {
              type: 'verbatim',
              diarization_mode: 'speaker',
            },
          },
        },
      };
      const res = await fetchImpl(`${normalizedBase}/v1beta/interactions`, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(transcribeBody),
      });
      if (!res.ok) {
        const detail = await res.text();
        throw new Error(`Gemini Transcribe error (${res.status}): ${detail.slice(0, 300)}`);
      }
      const rawJson = await res.json();
      const text = extractInteractionText(rawJson);
      return {
        transcript: text,
        noteMarkdown: text ? `${text}\n\n#语音/录音` : '',
        segments: [],
        resolvedModel,
      };
    }

    const interactionBody = {
      model: resolvedModel,
      store: false,
      system_instruction: AUDIO_SYSTEM_PROMPT,
      input: [
        audioPart,
        {
          type: 'text',
          text: '请对这段录音执行说话人分离逐字转写，并生成对应的结构化笔记。',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: AUDIO_ANALYSIS_SCHEMA,
      },
    };

    const res = await fetchImpl(`${normalizedBase}/v1beta/interactions`, {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(interactionBody),
    });

    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`Gemini Interactions audio error (${res.status}): ${detail.slice(0, 300)}`);
    }

    const payload = await res.json();
    const jsonText = extractInteractionText(payload);
    if (!jsonText) {
      throw new Error('Gemini returned empty audio analysis');
    }

    const analysis = JSON.parse(jsonText) as GeminiAudioAnalysis;
    const transcript = formatDiarizedTranscript(analysis);
    const noteMarkdown = formatNoteMarkdown(analysis);

    return {
      transcript,
      noteMarkdown,
      segments: Array.isArray(analysis.segments) ? analysis.segments : [],
      resolvedModel,
    };
  } finally {
    if (uploadedFileName) {
      await deleteGeminiFile({
        baseUrl: normalizedBase,
        apiKey,
        fileName: uploadedFileName,
        fetchImpl,
      });
    }
  }
}
