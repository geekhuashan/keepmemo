import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { prisma } from '../prisma';
import { AiModelFactory } from './aiModelFactory';
import { ProgressResult } from '@shared/lib/types';
import { PDFLoader } from '@langchain/community/document_loaders/fs/pdf';
import { DocxLoader } from '@langchain/community/document_loaders/fs/docx';
import { CSVLoader } from '@langchain/community/document_loaders/fs/csv';
import { TextLoader } from 'langchain/document_loaders/fs/text';
import { UnstructuredLoader } from '@langchain/community/document_loaders/fs/unstructured';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { FileService } from '../lib/files';
import { Context } from '../context';
import { CreateNotification } from '../routerTrpc/notification';
import { NotificationType } from '@shared/lib/prismaZodType';
import { CoreMessage } from '@mastra/core';
import { MDocument } from '@mastra/rag';
import { embedMany } from 'ai';
import { RebuildEmbeddingJob } from '../jobs/rebuildEmbeddingJob';
import { userCaller } from '../routerTrpc/_app';

import { getAllPathTags } from '@server/lib/helper';
import { commentWebhookInclude, sendCommentWebhook } from '@server/lib/commentWebhook';
import { publicUnprotectedNote, readableReferenceNote } from '../lib/noteReferenceAccess';
import { TRPCError } from '@trpc/server';
import { LibSQLVector } from '@mastra/libsql';
import { RuntimeContext } from "@mastra/core/di";
import { transcribeAudioWithGemini, type GeminiDiarizedSegment } from './providers/geminiAudio';

export function isImage(filePath: string): boolean {
  if (!filePath) return false;
  const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg'];
  return imageExtensions.some((ext) => filePath.toLowerCase().endsWith(ext));
}

export function isAudio(filePath: string, mimeType?: string | null): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('audio/')) return true;
  if (!filePath) return false;
  const lower = filePath.toLowerCase();
  if (/my_recording_.*\.mp4$/.test(lower)) return true;
  const audioExtensions = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.wma', '.opus', '.webm'];
  return audioExtensions.some((ext) => lower.endsWith(ext));
}

export class AiService {
  static isImage = isImage;
  static isAudio = isAudio;

  static async loadFileContent(filePath: string): Promise<string> {
    try {
      let loader: BaseDocumentLoader;
      switch (true) {
        case filePath.endsWith('.pdf'):
          loader = new PDFLoader(filePath);
          break;
        case filePath.endsWith('.docx') || filePath.endsWith('.doc'):
          loader = new DocxLoader(filePath);
          break;
        case filePath.endsWith('.txt'):
          loader = new TextLoader(filePath);
          break;
        case filePath.endsWith('.csv'):
          console.log('load csv');
          loader = new CSVLoader(filePath);
          break;
        default:
          loader = new UnstructuredLoader(filePath);
      }
      const docs = await loader.load();
      return docs.map((doc) => doc.pageContent).join('\n');
    } catch (error) {
      console.error('File loading error:', error);
      throw new Error(`can not load file: ${filePath}`);
    }
    return '';
  }

  static async embeddingDeleteAll(id: number, VectorStore: LibSQLVector) {
    await VectorStore.truncateIndex({ indexName: 'blinko' });
  }

  static async embeddingDeleteAllAttachments(filePath: string, VectorStore: LibSQLVector) {
    await VectorStore.truncateIndex({ indexName: 'blinko' });
  }

  static async embeddingUpsert({ id, content, type, createTime, updatedAt }: { id: number; content: string; type: 'update' | 'insert'; createTime: Date; updatedAt?: Date }) {
    try {
      const { VectorStore, Embeddings } = await AiModelFactory.GetProvider();
      if (!Embeddings) {
        throw new Error("No embeddings model config")
      }
      const config = await AiModelFactory.globalConfig();

      if (config.excludeEmbeddingTagId) {
        const tag = await prisma.tag.findUnique({ where: { id: config.excludeEmbeddingTagId } });
        if (tag && content.includes(tag.name)) {
          console.warn('this note is not allowed to be embedded:', tag.name);
          return { ok: false, msg: 'tag is not allowed to be embedded' };
        }
      }

      const note = await prisma.notes.findUnique({
        where: { id },
        select: { metadata: true, attachments: true }
      });

      const chunks = await MDocument.fromMarkdown(content).chunk();
      if (type == 'update') {
        AiModelFactory.queryAndDeleteVectorById(id);
      }

      const { embeddings } = await embedMany({
        values: chunks.map((chunk) => chunk.text + 'Create At: ' + createTime.toISOString() + ' Update At: ' + updatedAt?.toISOString()),
        model: Embeddings,
      });

      await VectorStore.upsert({
        indexName: 'blinko',
        vectors: embeddings,
        metadata: chunks?.map((chunk) => ({ text: chunk.text, id, noteId: id, createTime, updatedAt })),
      });

      try {
        await prisma.notes.update({
          where: { id },
          data: {
            metadata: {
              //@ts-ignore
              ...(note?.metadata || {}),
              isIndexed: true,
            },
            updatedAt,
          },
        });
      } catch (error) {
        console.log(error);
      }

      return { ok: true };
    } catch (error) {
      console.log(error, 'embeddingUpsert error');
      return { ok: false, error: error?.message };
    }
  }

  //api/file/123.pdf
  static async embeddingInsertAttachments({ id, updatedAt, filePath }: { id: number; updatedAt?: Date; filePath: string }) {
    try {

      const fileResult = await FileService.getFile(filePath);
      let content: string;
      try {
        if (AiService.isImage(filePath)) {
          content = await AiModelFactory.describeImage(fileResult.path);
        } else {
          content = await AiService.loadFileContent(fileResult.path);
        }
      } finally {
        // Clean up temporary file if needed
        if (fileResult.isTemporary && fileResult.cleanup) {
          await fileResult.cleanup();
        }
      }
      const { VectorStore, TokenTextSplitter, Embeddings } = await AiModelFactory.GetProvider();
      if (!Embeddings) {
        throw new Error("No embeddings model config")
      }
      const doc = MDocument.fromText(content);
      const chunks = await doc.chunk();

      const { embeddings } = await embedMany({
        values: chunks.map((chunk) => chunk.text + 'Create At: ' + updatedAt?.toISOString() + ' Update At: ' + updatedAt?.toISOString()),
        model: Embeddings,
      });

      await VectorStore.upsert({
        indexName: 'blinko',
        vectors: embeddings,
        metadata: chunks?.map((chunk) => ({ text: chunk.text, id, noteId: id, isAttachment: true, updatedAt })),
      });

      try {
        const note = await prisma.notes.findUnique({
          where: { id },
          select: { metadata: true }
        });
        await prisma.notes.update({
          where: { id },
          data: {
            metadata: {
              //@ts-ignore
              ...(note?.metadata || {}),
              isIndexed: true,
              isAttachmentsIndexed: true,
            },
            updatedAt,
          },
        });
      } catch (error) {
        console.log(error);
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error };
    }
  }

  static async embeddingDelete({ id }: { id: number }) {
    AiModelFactory.queryAndDeleteVectorById(id);
    return { ok: true };
  }

  static async *rebuildEmbeddingIndex({ force = false }: { force?: boolean }): AsyncGenerator<ProgressResult & { progress?: { current: number; total: number } }, void, unknown> {
    // This method is now a wrapper around the RebuildEmbeddingJob
    // We'll just return a simple message directing to use the job instead
    yield {
      type: 'info' as const,
      content: 'Rebuild embedding index task started - check task progress for details',
      progress: { current: 0, total: 0 },
    };

    // Start the job
    await RebuildEmbeddingJob.ForceRebuild(force);
  }

  static getChatHistory({ conversations }: { conversations: { role: string; content: string }[] }) {
    const conversationMessage = conversations.map((i) => {
      if (i.role == 'user') {
        return new HumanMessage(i.content);
      }
      return new AIMessage(i.content);
    });
    conversationMessage.pop();
    return conversationMessage;
  }

  static async enhanceQuery({ query, ctx }: { query: string; ctx: Context }) {
    try {
      const { notes } = await AiModelFactory.queryVector(query, Number(ctx.id));
      return notes;
    } catch (error) {
      console.error('Error in enhanceQuery:', error);
      return [];
    }
  }

  static async completions({
    question,
    conversations,
    withTools,
    withRAG = true,
    withOnline = false,
    includeUserName = true,
    systemPrompt,
    signal,
    ctx,
  }: {
    question: string;
    conversations: CoreMessage[];
    withTools?: boolean;
    withRAG?: boolean;
    withOnline?: boolean;
    includeUserName?: boolean;
    systemPrompt?: string;
    signal?: AbortSignal;
    ctx: Context;
  }) {
    // Fold all system context into a single agent instruction so that only ONE
    // system message reaches the model. Some providers (e.g. Qwen/DashScope) reject
    // multiple leading system messages with "System message must be at the beginning".
    // See https://github.com/blinkospace/blinko/issues/1122
    const historySystem = conversations
      .filter((m) => m.role === 'system')
      .map((m) => m.content as string);
    const cleanedConversations = conversations.filter((m) => m.role !== 'system');

    const accountId = Number(ctx.id);
    const notes = withRAG ? (await AiModelFactory.queryVector(question, accountId)).notes : [];
    const noteContext = notes.length ? `This is the note content:\n${notes.map(note => note.content).join('\n')}` : '';

    const contextParts = [
      ...historySystem,
      includeUserName && `Current user name: ${ctx.name}`,
      systemPrompt,
      noteContext,
    ].filter(Boolean);

    cleanedConversations.push({
      role: 'user',
      content: question,
    });
    const runtimeContext = new RuntimeContext();
    runtimeContext.set('accountId', accountId);
    const agent = await AiModelFactory.BaseChatAgent({
      withTools,
      withOnlineSearch: withOnline,
      extraInstructions: contextParts.join('\n\n'),
    });
    const result = await agent.stream(cleanedConversations, { runtimeContext, abortSignal: signal });
    return { result, notes };
  }

  static async AIComment(
    { content, noteId }: { content: string; noteId: number },
    ctx?: Pick<Context, 'id'> & { requiresTwoFactor?: boolean },
  ) {
    // Comments are allowed for public readers, owners and internal share recipients.
    const readable = [publicUnprotectedNote()];
    const accountId = Number(ctx?.id);
    if (!ctx?.requiresTwoFactor && Number.isInteger(accountId) && accountId > 0 && accountId <= 2_147_483_647) {
      readable.push(readableReferenceNote(accountId));
    }
    const note = await prisma.notes.findFirst({
      where: { id: noteId, OR: readable },
      select: { content: true, accountId: true },
    });
    if (!note) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'You do not have permission to comment on this note' });
    }

    const agent = await AiModelFactory.CommentAgent();
    const result = await agent.generate([
      { role: 'user', content },
      { role: 'user', content: `This is the note content: ${note.content}` },
    ]);

    const comment = await prisma.comments.create({
      data: {
        content: result.text.trim(),
        noteId,
        guestName: 'Blinko AI',
        guestIP: '',
        guestUA: '',
      },
      include: commentWebhookInclude,
    });
    sendCommentWebhook('comment.created', comment, {});
    await CreateNotification({
      accountId: note.accountId ?? 0,
      title: 'comment-notification',
      content: 'comment-notification',
      type: NotificationType.COMMENT,
    });
    return comment;
  }

  static async postProcessNote({ noteId, ctx }: { noteId: number; ctx: Context }) {
    try {
      const runtimeContext = new RuntimeContext();
      runtimeContext.set('accountId', ctx.id);

      const caller = userCaller(ctx);
      // Get the configuration
      const config = await AiModelFactory.globalConfig();

      // Check if post-processing is enabled
      if (!config.isUseAiPostProcessing) {
        return { success: false, message: 'AI post-processing not enabled' };
      }

      // Fetch the note
      const note = await prisma.notes.findUnique({
        where: { id: noteId },
        select: {
          content: true,
          accountId: true,
          type: true,
          tags: {
            include: {
              tag: true,
            },
          },
        },
      });
      let noteType = 'blinko'
      switch (note?.type) {
        case 0:
          noteType = 'blinko';
          break;
        case 1:
          noteType = 'note';
          break;
        case 2:
          noteType = 'todo';
          break;
        default:
          noteType = 'blinko';
      }

      if (!note) {
        return { success: false, message: 'Note not found' };
      }

      const processingMode = config.aiPostProcessingMode || 'comment';

      // Handle custom processing mode
      if (processingMode === 'custom') {
        // Get all tags for tag replacement
        const tags = await getAllPathTags();
        const tagsList = tags.join(', ');

        // Get custom prompt and replace variables
        let customPrompt = config.aiCustomPrompt || 'Analyze the following note content and provide feedback.';
        customPrompt = customPrompt.replace('{tags}', tagsList).replace('{note}', note.content);
        const withOnlineSearch = !!config.tavilyApiKey;
        // Process with AI using BaseChatAgent with tools

        const agent = await AiModelFactory.BaseChatAgent({
          withTools: true,
          withOnlineSearch: withOnlineSearch,
          extraInstructions: `You are an AI assistant that helps to process notes. You MUST use the available tools to complete your task.
This is a one-time conversation, so you MUST take action immediately using the tools provided.
You have access to tools that can help you modify notes, add comments, or create new notes.
DO NOT just respond with suggestions or analysis - you MUST use the appropriate tool to implement your changes.
If you need to add a comment, use the createCommentTool.
If you need to update the note, use the updateBlinkoTool.
If you need to create a new note, use the upsertBlinkoTool.
Remember: ALWAYS use tools to implement your suggestions rather than just describing what should be done.`,
        });
        const result = await agent.generate([
          {
            role: 'user',
            content: `Current user name: ${ctx.name}\n${customPrompt}\n\nNote ID: ${noteId}\nNote content:\n${note.content}
            Current Note Type: ${noteType}`
          }
        ], {
          runtimeContext
        });

        return { success: true, message: 'Custom processing completed' };
      }

      // Get the custom prompt, or use default
      const prompt = config.aiCommentPrompt || 'Analyze the following note content. Extract key topics as tags and provide a brief summary of the main points.';

      // Process with AI
      const agent = await AiModelFactory.CommentAgent();
      const result = await agent.generate([
        {
          role: 'user',
          content: prompt,
        },
        {
          role: 'user',
          content: `Note content: ${note.content}`,
        },
      ]);

      const aiResponse = result.text.trim();

      // Handle based on the processing mode
      if (processingMode === 'comment' || processingMode === 'both') {
        // Add comment
        const comment = await prisma.comments.create({
          data: {
            content: aiResponse,
            noteId,
            guestName: 'Blinko AI',
            guestIP: '',
            guestUA: '',
          },
          include: commentWebhookInclude,
        });
        sendCommentWebhook('comment.created', comment, ctx);

        await CreateNotification({
          accountId: note.accountId ?? 0,
          title: 'ai-post-processing-notification',
          content: 'ai-processed-your-note',
          type: NotificationType.COMMENT,
        });
      }

      if (processingMode === 'tags' || processingMode === 'both') {
        try {
          let suggestedTags: string[] = [];
          // If no clear tag format, process with an agent specialized for tag extraction
          const aiTagsPrompt = config.aiTagsPrompt
          let tagAgent: any;
          if (aiTagsPrompt != '') {
            tagAgent = await AiModelFactory.TagAgent(aiTagsPrompt);
          } else {
            tagAgent = await AiModelFactory.TagAgent();
          }
          const tags = await getAllPathTags();
          const result = await tagAgent.generate(
            `Existing tags list:  [${tags.join(', ')}]\n Note content:\n${note.content}`
          )
          suggestedTags = result.text.split(',').map((tag) => tag.trim());
          // Filter out empty tags and limit to 5 tags max
          suggestedTags = suggestedTags.filter(Boolean).slice(0, 5);
          caller.notes.upsert({
            id: noteId,
            content: note.content + '\n' + suggestedTags.join(' '),
          });
        } catch (error) {
          console.error('Error processing tags:', error);
        }
      }

      if (processingMode === 'smartEdit' || processingMode === 'both') {
        try {
          const smartEditPrompt = config.aiSmartEditPrompt || 'Improve this note by organizing content, adding headers, and enhancing readability.';
          const agent = await AiModelFactory.BaseChatAgent({
            withTools: true,
            extraInstructions: `You are an AI assistant that helps to improve notes. You'll be provided with a note content, and your task is to enhance it according to instructions. You have access to tools that can help you modify the note. Use these tools to make the requested improvements.`,
          });
          const result = await agent.generate([
            {
              role: 'user',
              content: `\nCurrent user id: ${ctx.id}\nCurrent user name: ${ctx.name}\n${smartEditPrompt}\n\nNote ID: ${noteId}\nNote content:\n${note.content}`
            }
          ], {
            runtimeContext
          });
          const comment = await prisma.comments.create({
            data: {
              content: result.text,
              noteId,
              guestName: 'Blinko AI',
              guestIP: '',
              guestUA: '',
            },
            include: commentWebhookInclude,
          });
          sendCommentWebhook('comment.created', comment, ctx);
        } catch (error) {
          console.error('Error during smart edit:', error);
          const comment = await prisma.comments.create({
            data: {
              content: `⚠️ **Smart Edit Error**\n\nI encountered an error while trying to edit this note. This may happen if the AI model doesn't support function calling or if there was an issue with the edit process.\n\nError details: ${error.message}`,
              noteId,
              guestName: 'Blinko AI',
              guestIP: '',
              guestUA: '',
            },
            include: commentWebhookInclude,
          });
          sendCommentWebhook('comment.created', comment, ctx);
        }
      }

      return { success: true, message: 'Note processed successfully' };
    } catch (error) {
      console.error('Error in post-processing note:', error);
      return { success: false, message: error.message || 'Unknown error' };
    }
  }

  /**
   * Transcribe audio file to text
   * @param filePath Audio file path
   * @param voiceModelId Voice model ID
   * @param accountId User account ID
   * @returns Transcribed text content
   */
  static async transcribeAudioDetailed({
    filePath,
    voiceModelId,
    accountId
  }: {
    filePath: string;
    voiceModelId: number;
    accountId: number;
  }): Promise<{
    transcript: string;
    noteMarkdown?: string;
    segments?: GeminiDiarizedSegment[];
    resolvedModel?: string;
  }> {
    try {
      const voiceModel = await prisma.aiModels.findUnique({
        where: { id: voiceModelId },
        include: { provider: true },
      });

      if (!voiceModel || !(voiceModel.capabilities as any)?.audio) {
        throw new Error('Voice model not found or does not support audio');
      }

      const fs = await import('fs');
      if (!fs.existsSync(filePath)) {
        throw new Error(`Audio file not found: ${filePath}`);
      }

      const providerType = (voiceModel.provider?.provider || '').toLowerCase();
      const modelKeyLower = (voiceModel.modelKey || '').toLowerCase();
      const isGemini =
        providerType === 'google' ||
        providerType === 'gemini' ||
        (providerType !== 'openai' && modelKeyLower.startsWith('gemini-'));

      if (isGemini) {
        const apiKey =
          voiceModel.provider?.apiKey ||
          process.env.GEMINI_API_KEY ||
          process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
          '';
        return await transcribeAudioWithGemini({
          filePath,
          apiKey,
          baseURL: voiceModel.provider?.baseURL,
          modelKey: voiceModel.modelKey,
        });
      }

      // Initialize the voice provider independently from the main chat model.
      // Voice-only deployments should not need a separate text model just to transcribe audio.
      const { audioModel } = await AiModelFactory.GetAudioProvider(voiceModelId);
      const path = await import('path');
      const fileExtension = path.extname(filePath).toLowerCase().substring(1);
      const audioStream = fs.createReadStream(filePath);
      const transcription = await audioModel?.listen(audioStream, {
        filetype: fileExtension || 'mp3',
      });
      const text = transcription?.toString() || '';
      return {
        transcript: text,
        resolvedModel: voiceModel.modelKey,
      };
    } catch (error: any) {
      console.error('Error transcribing audio:', error);
      throw new Error(`Audio transcription failed: ${error.message}`);
    }
  }

  static async transcribeAudio(params: {
    filePath: string;
    voiceModelId: number;
    accountId: number;
  }): Promise<string> {
    const res = await this.transcribeAudioDetailed(params);
    return res.transcript;
  }

  /**
   * Process audio attachments for transcription
   * @param attachments Array of attachments to process
   * @param voiceModelId Voice model ID
   * @param accountId User account ID
   * @returns Transcription results
   */
  static async processNoteAudioAttachments({
    noteId,
    attachments,
    voiceModelId,
    accountId
  }: {
    noteId: number;
    attachments: Array<{ name: string; path: string; type?: string }>;
    voiceModelId: number;
    accountId: number;
  }): Promise<{
    success: boolean;
    transcriptions: Array<{
      fileName: string;
      transcription: string;
      noteMarkdown?: string;
      attachmentId?: number;
    }>;
  }> {
    try {
      const audioAttachments = attachments.filter(attachment =>
        this.isAudio(attachment.name || attachment.path, attachment.type)
      );

      if (audioAttachments.length === 0) {
        return { success: true, transcriptions: [] };
      }

      const transcriptions: Array<{
        fileName: string;
        transcription: string;
        noteMarkdown?: string;
        attachmentId?: number;
      }> = [];

      const voiceModel = await prisma.aiModels.findUnique({
        where: { id: voiceModelId },
        select: { modelKey: true },
      });

      for (const attachment of audioAttachments) {
        let cleanup: (() => Promise<void>) | undefined;
        const storedAttachment = await prisma.attachments.findFirst({
          where: {
            noteId,
            path: attachment.path,
          },
          select: { id: true },
        });

        const existingTranscription = storedAttachment
          ? await prisma.noteTranscription.findUnique({
              where: {
                noteId_attachmentId: {
                  noteId,
                  attachmentId: storedAttachment.id,
                },
              },
            })
          : await prisma.noteTranscription.findFirst({
              where: { noteId, accountId, attachmentId: null },
              orderBy: { createdAt: 'desc' },
            });

        const previousRawText = existingTranscription?.rawText || '';
        const previousEditedText = existingTranscription?.editedText || '';
        const hasManualUserEdits =
          Boolean(previousEditedText.trim()) && previousEditedText !== previousRawText;

        const transcriptionRecord = existingTranscription
          ? await prisma.noteTranscription.update({
              where: { id: existingTranscription.id },
              data: {
                status: 'processing',
                error: null,
                model: voiceModel?.modelKey || '',
              },
            })
          : await prisma.noteTranscription.create({
              data: {
                noteId,
                attachmentId: storedAttachment?.id,
                accountId,
                status: 'processing',
                model: voiceModel?.modelKey || '',
              },
            });

        try {
          // Use FileService to get file path (handles both local and S3 storage)
          const fileResult = await FileService.getFile(attachment.path);
          cleanup = fileResult.cleanup;

          const detailed = await this.transcribeAudioDetailed({
            filePath: fileResult.path,
            voiceModelId,
            accountId,
          });

          await prisma.noteTranscription.update({
            where: { id: transcriptionRecord.id },
            data: {
              status: 'completed',
              rawText: detailed.transcript,
              editedText: hasManualUserEdits ? previousEditedText : detailed.transcript,
              ...(detailed.segments && detailed.segments.length > 0
                ? { segments: detailed.segments as any }
                : {}),
              ...(detailed.resolvedModel ? { model: detailed.resolvedModel } : {}),
              error: null,
            },
          });

          transcriptions.push({
            fileName: attachment.name || attachment.path,
            transcription: detailed.transcript,
            noteMarkdown: detailed.noteMarkdown,
            attachmentId: storedAttachment?.id,
          });

          console.log(`Transcribed audio: ${attachment.name}`);
        } catch (error) {
          console.error(`Failed to transcribe audio ${attachment.name}:`, error);
          await prisma.noteTranscription.update({
            where: { id: transcriptionRecord.id },
            data: {
              status: 'failed',
              error: error instanceof Error ? error.message : String(error),
            },
          }).catch((recordError) => {
            console.error(`Failed to update transcription status for ${attachment.name}:`, recordError);
          });
        } finally {
          // Clean up temporary file if using S3 storage
          if (cleanup) {
            try {
              await cleanup();
            } catch (cleanupError) {
              console.error(`Failed to cleanup temporary file for ${attachment.name}:`, cleanupError);
            }
          }
        }
      }

      return { success: true, transcriptions };
    } catch (error) {
      console.error('Error processing note audio attachments:', error);
      return { success: false, transcriptions: [] };
    }
  }
}
