import type { Prisma } from '@prisma/client';
import { z } from 'zod/v3';
import { lockPendingTaskForContext } from '@server/lib/agentTask';
import { prisma } from '@server/prisma';

const MAX_SEARCH_TAGS = 20;
const MAX_TAG_NAME_CHARS = 128;
const MAX_SUMMARY_CHARS = 240;
const MAX_CONTEXT_NOTES = 20;
const MAX_TRANSCRIPTS_PER_NOTE = 5;

const noteId = z.number().int().min(1).max(2_147_483_647);
const searchDate = z.union([
  z.string().date(),
  z.string().datetime({ offset: true }).refine((value) => Number.isFinite(Date.parse(value)), 'Invalid timestamp'),
]);
const searchText = z.string().trim().max(256).regex(/^[^\0]*$/, 'Text cannot contain NUL characters');
const searchInput = z.object({
  query: searchText.optional().describe('Case-insensitive keyword or phrase in note text. Omit or leave blank to browse recent notes.'),
  tag: z.union([searchText.min(1), noteId]).optional().describe('Exact tag name (optional leading #, case-insensitive) or numeric tag ID from a prior result.'),
  startDate: searchDate.optional().describe('Inclusive creation time. Use YYYY-MM-DD (UTC midnight) or an ISO timestamp with timezone.'),
  endDate: searchDate.optional().describe('Exclusive creation time. Use YYYY-MM-DD (UTC midnight) or an ISO timestamp with timezone.'),
  limit: z.number().int().min(1).max(30).default(10).describe('Maximum notes to return, newest first.'),
});

const contextInput = z.object({
  noteIds: z.array(noteId).min(1).max(MAX_CONTEXT_NOTES).describe('Selected note IDs from searchNotes or the assigned task’s sourceIds, in priority order.'),
  taskId: noteId.describe('Waiting task ID from listTasks. With this ID, all requested notes must belong to the task. Required for task-only connections.').optional(),
  limit: z.number().int().min(1).max(MAX_CONTEXT_NOTES).default(5).describe('Maximum distinct IDs to read, in request order.'),
  maxChars: z.number().int().min(1).max(20_000).default(6_000).describe('Shared character budget across note bodies, transcripts and any previous reply and its instruction.'),
  includeTranscripts: z.boolean().default(false).describe('Include up to five saved nonempty transcripts per note, preferring edited text. With taskId, the task must also allow transcripts.'),
});

const sourceSelect = { id: true, createdAt: true, updatedAt: true } as const;

// Match the source access rule used by proposeNote.
function ownedSourceNotes(accountId: number): Prisma.notesWhereInput {
  return { accountId, isRecycle: false };
}

function escapeLike(value: string) {
  // Prisma uses ILIKE for case-insensitive PostgreSQL filters.
  return value.replace(/[\\%_]/g, '\\$&');
}

function takeText(text: string, maxChars: number) {
  let chars = 0;
  let end = 0;
  for (const character of text) {
    if (chars === maxChars) break;
    chars++;
    end += character.length;
  }
  return { text: text.slice(0, end), chars, truncated: end < text.length };
}

function takePreviousReply(reply: { instruction: string; content: string }, maxChars: number) {
  const instruction = takeText(reply.instruction, Math.floor(maxChars / 3));
  const content = takeText(reply.content, maxChars - instruction.chars);
  const priorInstruction = content.truncated ? instruction : takeText(reply.instruction, maxChars - content.chars);
  return {
    chars: priorInstruction.chars + content.chars,
    reply: {
      instruction: priorInstruction.text,
      content: content.text,
      truncated: priorInstruction.truncated || content.truncated,
    },
  };
}

export const searchNotesTool = {
  description: 'Find active KeepMemo notes you own by keyword, tag or creation date, or use {} for recent notes. Review IDs, dates, tags and short previews, then send only relevant IDs to getNoteContext for quotes and citations.',
  inputSchema: searchInput,
  async execute({ context, accountId }: { context: z.infer<typeof searchInput>; accountId: number }) {
    const start = context.startDate ? new Date(context.startDate) : undefined;
    const end = context.endDate ? new Date(context.endDate) : undefined;
    if (start && end && start >= end) {
      return { success: false, error: 'startDate must be earlier than endDate' };
    }

    const tag = typeof context.tag === 'string' ? context.tag.replace(/^#/, '').trim() : context.tag;
    if (tag === '') return { success: false, error: 'tag must contain a name or be a numeric tag ID' };

    const notes = await prisma.notes.findMany({
      where: {
        ...ownedSourceNotes(accountId),
        isArchived: false,
        ...(context.query && { content: { contains: escapeLike(context.query), mode: 'insensitive' } }),
        ...(tag !== undefined && {
          tags: {
            some: {
              tag: typeof tag === 'number' ? { id: tag } : { name: { equals: escapeLike(tag), mode: 'insensitive' } },
            },
          },
        }),
        ...(start || end ? { createdAt: { gte: start, lt: end } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: context.limit + 1,
      select: {
        ...sourceSelect,
        content: true,
        tags: {
          orderBy: { tagId: 'asc' },
          take: MAX_SEARCH_TAGS + 1,
          select: { tag: { select: { id: true, name: true } } },
        },
      },
    });

    return {
      success: true,
      hasMore: notes.length > context.limit,
      notes: notes.slice(0, context.limit).map((note) => {
        const summary = takeText(note.content.trim().replace(/\s+/g, ' '), MAX_SUMMARY_CHARS);
        const tags = note.tags.slice(0, MAX_SEARCH_TAGS).map(({ tag }) => ({
          id: tag.id,
          name: takeText(tag.name, MAX_TAG_NAME_CHARS),
        }));
        return {
          id: note.id,
          createdAt: note.createdAt.toISOString(),
          updatedAt: note.updatedAt.toISOString(),
          tags: tags.map(({ id, name }) => ({ id, name: name.text })),
          tagsTruncated: note.tags.length > MAX_SEARCH_TAGS || tags.some(({ name }) => name.truncated),
          summary: summary.text,
          summaryTruncated: summary.truncated,
        };
      }),
    };
  },
};

export const getNoteContextTool = {
  description: 'Read bounded KeepMemo context from owned notes outside the trash. For assigned work, pass the waiting taskId and select IDs from its sourceIds in listTasks. Task-only connections require taskId. A follow-up may include previousReply as reference material. Follow the user’s current task instruction from listTasks. With broader access you can also read selected IDs from searchNotes. Cite each claim with its source noteId and path, and use transcript IDs for transcript quotes. Check truncation and unavailable or omitted IDs before quoting.',
  inputSchema: contextInput,
  taskOnlyInputSchema: contextInput.required({ taskId: true }),
  async execute({ context, accountId, origin }: {
    context: z.infer<typeof contextInput>;
    accountId: number;
    origin?: { id: number; taskOnly: boolean };
  }) {
    const { taskId } = context;
    if (origin?.taskOnly && taskId === undefined) {
      return { success: false as const, error: 'Task-only connections must provide a task ID' };
    }
    if (taskId !== undefined && !origin) {
      return { success: false as const, error: 'An agent connection is required to read task sources' };
    }
    const noteIds = [...new Set(context.noteIds)];
    const selectedIds = noteIds.slice(0, context.limit);
    const omittedIds = noteIds.slice(context.limit);
    const readNotes = async (db: Pick<Prisma.TransactionClient, 'notes'>, includeTranscripts: boolean) => ({
      includeTranscripts,
      rows: await db.notes.findMany({
        where: { ...ownedSourceNotes(accountId), id: { in: selectedIds } },
        select: {
          ...sourceSelect,
          content: true,
          transcriptions: includeTranscripts ? {
            where: { OR: [{ editedText: { not: '' } }, { rawText: { not: '' } }] },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: MAX_TRANSCRIPTS_PER_NOTE + 1,
            select: { id: true, attachmentId: true, editedText: true, rawText: true },
          } : false,
        },
      }),
    });

    const result = taskId !== undefined && origin
      ? await prisma.$transaction(async (tx) => {
        const task = await lockPendingTaskForContext(tx, accountId, origin.id, taskId);
        if (!task) return { error: 'Agent task is unavailable' };
        if (!noteIds.every((id) => task.sourceIds.includes(id))) {
          return { error: 'Notes must be selected from the assigned task sources' };
        }
        let previousReply: { instruction: string; content: string } | undefined;
        if (task.previousDraftId !== null) {
          const draft = await tx.agentDraft.findFirst({
            where: {
              id: task.previousDraftId,
              accountId,
              originId: origin.id,
              task: { is: { accountId, connectionId: origin.id, closedAt: { not: null } } },
            },
            select: { content: true, task: { select: { instruction: true } } },
          });
          if (!draft?.task) return { error: 'Previous task reply is unavailable' };
          previousReply = { instruction: draft.task.instruction, content: draft.content };
        }

        const sources = await readNotes(tx, context.includeTranscripts && task.includeTranscripts);
        if (sources.rows.length && task.firstReadAt === null) {
          await tx.agentTask.updateMany({
            where: { id: taskId, firstReadAt: null },
            data: { firstReadAt: new Date() },
          });
        }
        return { ...sources, previousReply };
      }, { isolationLevel: 'ReadCommitted' })
      : { ...await readNotes(prisma, context.includeTranscripts), previousReply: undefined };
    if ('error' in result) return { success: false as const, error: result.error };

    const { rows, includeTranscripts, previousReply } = result;
    // Reserve up to a third for the previous reply while leaving notes the larger share.
    const reservedChars = previousReply ? takePreviousReply(previousReply, Math.floor(context.maxChars / 3)).chars : 0;
    let remainingChars = context.maxChars - reservedChars;
    const readText = (value: string) => {
      const result = takeText(value, remainingChars);
      remainingChars -= result.chars;
      return result;
    };
    const byId = new Map(rows.map((row) => [row.id, row]));
    const unavailableIds: number[] = [];
    const notes = selectedIds.flatMap((id) => {
      const note = byId.get(id);
      if (!note) {
        unavailableIds.push(id);
        return [];
      }

      const content = readText(note.content);
      const records = note.transcriptions ?? [];
      const transcripts = records.slice(0, MAX_TRANSCRIPTS_PER_NOTE).map((record) => {
        const { text, truncated } = readText(record.editedText || record.rawText);
        return { id: record.id, attachmentId: record.attachmentId, text, truncated };
      });
      const transcriptsTruncated = records.length > MAX_TRANSCRIPTS_PER_NOTE || transcripts.some((record) => record.truncated);
      return [{
        source: {
          noteId: id,
          path: `/detail?id=${id}`,
          createdAt: note.createdAt.toISOString(),
          updatedAt: note.updatedAt.toISOString(),
        },
        content: content.text,
        contentTruncated: content.truncated,
        ...(includeTranscripts && { transcripts, transcriptsTruncated }),
        truncated: content.truncated || transcriptsTruncated,
      }];
    });

    const previous = previousReply && takePreviousReply(previousReply, remainingChars + reservedChars).reply;
    return {
      success: true as const,
      notes,
      unavailableIds,
      omittedIds,
      truncated: omittedIds.length > 0 || notes.some((note) => note.truncated) || previous?.truncated === true,
      ...(previous && { previousReply: previous }),
    };
  },
};
