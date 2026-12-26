import { describe, it, expect, mock, afterEach } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

mock.module('@server/lib/proxy', () => ({
  fetchWithProxy: async () => fetch,
}));

import {
  resolveGeminiAudioModel,
  detectAudioMimeType,
  formatDiarizedTranscript,
  formatNoteMarkdown,
  transcribeAudioWithGemini,
} from '../geminiAudio';

describe('Gemini Audio Diarization & Structured Note Provider', () => {
  const tempFiles: string[] = [];

  afterEach(() => {
    for (const f of tempFiles.splice(0)) {
      try {
        fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
  });

  it('upgrades legacy Gemini model keys to gemini-helium', () => {
    expect(resolveGeminiAudioModel('')).toBe('gemini-helium');
    expect(resolveGeminiAudioModel('gemini-1.5-pro')).toBe('gemini-helium');
    expect(resolveGeminiAudioModel('models/gemini-2.5-flash')).toBe('gemini-helium');
    expect(resolveGeminiAudioModel('gemini-helium')).toBe('gemini-helium');
    expect(resolveGeminiAudioModel('models/gemini-4-neon')).toBe('gemini-4-neon');
  });

  it('detects common audio MIME types accurately', () => {
    expect(detectAudioMimeType('/tmp/test.mp3')).toBe('audio/mp3');
    expect(detectAudioMimeType('/tmp/test.m4a')).toBe('audio/m4a');
    expect(detectAudioMimeType('/tmp/test.wav')).toBe('audio/wav');
    expect(detectAudioMimeType('/tmp/test.webm')).toBe('audio/webm');
  });

  it('formats multi-speaker diarized transcript and meeting markdown', () => {
    const sample = {
      recordingType: 'meeting' as const,
      speakerCount: 2,
      title: 'KeepMemo 语音转写方案对齐',
      polishedNote: '本次讨论确定接入 Gemini 多模态音频接口，实现说话人分离与会议纪要自动入库。',
      chapters: [
        {
          timestamp: '00:05',
          heading: '需求与痛点分析',
          summary: '梳理了得到大脑历史录音笔记迁移后的多人对话识别需求。',
        },
      ],
      todos: ['花衫：在手机端测试一段双人对话录音'],
      highlights: ['一次理解音频并区分说话人，无需拼接两个接口。'],
      segments: [
        { speaker: '说话人1 (花衫)', timestamp: '00:02', content: '我们把得到大脑的录音转写接进来吧。' },
        { speaker: '说话人2', timestamp: '00:09', content: '没问题，直接用 Gemini 多模态音频区分说话人。' },
      ],
    };

    const transcript = formatDiarizedTranscript(sample);
    expect(transcript).toContain('🟢 说话人1 (花衫) [00:02]');
    expect(transcript).toContain('🟣 说话人2 [00:09]');

    const md = formatNoteMarkdown(sample);
    expect(md).toContain('### KeepMemo 语音转写方案对齐');
    expect(md).toContain('### 📌 章节要点');
    expect(md).toContain('`[00:05]` **需求与痛点分析**');
    expect(md).toContain('- [ ] 花衫：在手机端测试一段双人对话录音');
    expect(md).toContain('#语音/会议');
  });

  it('formats single-speaker quick memo cleanly with #语音/录音 tag', () => {
    const sample = {
      recordingType: 'quick_memo' as const,
      speakerCount: 1,
      title: '随手记',
      polishedNote: '明天早上九点记得去拿快递，顺便买两瓶牛奶。',
      chapters: [],
      todos: ['明早九点拿快递并买牛奶'],
      highlights: [],
      segments: [{ speaker: '说话人1', timestamp: '00:00', content: '嗯明天早上九点记得去拿快递，顺便买两瓶牛奶。' }],
    };

    const transcript = formatDiarizedTranscript(sample);
    expect(transcript).toBe('[00:00] 嗯明天早上九点记得去拿快递，顺便买两瓶牛奶。');

    const md = formatNoteMarkdown(sample);
    expect(md).toContain('明天早上九点记得去拿快递，顺便买两瓶牛奶。');
    expect(md).toContain('- [ ] 明早九点拿快递并买牛奶');
    expect(md).toContain('#语音/录音');
  });

  it('calls Gemini Interactions API with inline base64 audio and parses steps output', async () => {
    const tmpAudio = path.join(os.tmpdir(), `keepmemo-test-${Date.now()}.m4a`);
    fs.writeFileSync(tmpAudio, Buffer.from('fake-audio-bytes'));
    tempFiles.push(tmpAudio);

    let capturedUrl = '';
    let capturedBody: any = null;

    const fakeFetch = (async (url: any, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          status: 'completed',
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    recordingType: 'meeting',
                    speakerCount: 2,
                    title: '双人测试对话',
                    polishedNote: '测试说话人识别。',
                    chapters: [{ timestamp: '00:00', heading: '开场', summary: '双方打招呼。' }],
                    todos: [],
                    highlights: [],
                    segments: [
                      { speaker: '说话人1', timestamp: '00:00', content: '你好！' },
                      { speaker: '说话人2', timestamp: '00:03', content: '你好，听得很清楚。' },
                    ],
                  }),
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await transcribeAudioWithGemini({
      filePath: tmpAudio,
      apiKey: 'test-gemini-key',
      modelKey: 'gemini-helium',
      fetchImpl: fakeFetch,
    });

    expect(capturedUrl).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(capturedBody.model).toBe('gemini-helium');
    expect(capturedBody.store).toBe(false);
    expect(capturedBody.input[0].type).toBe('audio');
    expect(capturedBody.input[0].mime_type).toBe('audio/m4a');
    expect(res.resolvedModel).toBe('gemini-helium');
    expect(res.segments.length).toBe(2);
    expect(res.transcript).toContain('🟢 说话人1 [00:00]');
    expect(res.transcript).toContain('🟣 说话人2 [00:03]');
    expect(res.noteMarkdown).toContain('#语音/会议');
  });
});
