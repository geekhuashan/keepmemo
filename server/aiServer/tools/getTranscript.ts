import { createTool } from '@mastra/core/tools';
import { z } from 'zod/v3';
import { verifyToken } from '@server/lib/helper';
import { prisma } from '@server/prisma';

// Mastra 0.13's createTool types are incompatible with the repository's Zod v3 compatibility export.
// @ts-ignore
export const getTranscriptTool = createTool({
  id: 'get-keepmemo-transcript-tool',
  description: 'Read the saved voice transcription records for a KeepMemo note, optionally limited to a time range.',
  // @ts-ignore
  inputSchema: z.object({
    noteId: z.number().describe('The note ID'),
    transcriptionId: z.number().optional().describe('Read one transcription record when provided'),
    fromSecond: z.number().min(0).optional().describe('Only include segments ending after this second'),
    toSecond: z.number().min(0).optional().describe('Only include segments starting before this second'),
    token: z.string().optional().describe('internal use, do not pass!'),
  }),
  execute: async ({ context, runtimeContext }) => {
    const accountId = Number(runtimeContext?.get('accountId') || (await verifyToken(context.token))?.sub);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return { success: false, error: 'Authentication failed' };
    }

    if (context.toSecond !== undefined && context.fromSecond !== undefined && context.toSecond < context.fromSecond) {
      return { success: false, error: 'toSecond must be greater than or equal to fromSecond' };
    }

    const note = await prisma.notes.findFirst({
      where: {
        id: context.noteId,
        OR: [
          { accountId },
          { internalShares: { some: { accountId } } },
        ],
      },
      select: { id: true },
    });

    if (!note) {
      return { success: false, error: 'Note not found or you do not have permission to read it' };
    }

    const records = await prisma.noteTranscription.findMany({
      where: {
        noteId: context.noteId,
        ...(context.transcriptionId !== undefined ? { id: context.transcriptionId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });

    const transcriptions = records.map((record) => {
      const segments = Array.isArray(record.segments)
        ? record.segments.filter((segment) => {
          if (!segment || typeof segment !== 'object') return false;
          const item = segment as { start?: unknown; end?: unknown };
          const start = typeof item.start === 'number' ? item.start : 0;
          const end = typeof item.end === 'number' ? item.end : start;
          if (context.fromSecond !== undefined && end < context.fromSecond) return false;
          if (context.toSecond !== undefined && start > context.toSecond) return false;
          return true;
        })
        : record.segments;

      return {
        id: record.id,
        noteId: record.noteId,
        attachmentId: record.attachmentId,
        status: record.status,
        text: record.editedText || record.rawText,
        rawText: record.rawText,
        editedText: record.editedText,
        model: record.model,
        language: record.language,
        segments,
        error: record.error,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      };
    });

    return {
      success: true,
      noteId: context.noteId,
      transcriptions,
    };
  },
});
