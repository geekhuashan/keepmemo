import { createNoteOnce } from './noteSave';
import { Prisma, type PrismaClient } from '@prisma/client';
import { TRPCError } from '@trpc/server';
import { z } from 'zod/v3';
import { helper, type TagTreeNode } from '../../shared/lib/helper';
import { NoteType } from '../../shared/lib/types';
import { checkSourceNotes, lockTaskForReply, sameSourceIds } from './agentTask';

export const draftId = z.number().int().positive().max(2_147_483_647);
export const draftType = z.enum(['note', 'todo'], {
  errorMap: () => ({ message: 'Type must be note or todo' }),
});
const hasText = (value: string) => value.trim().length > 0 && !value.includes('\0');
export const draftContent = z.string().refine(hasText, 'Enter valid, non-empty content');
export const agentRequestId = z.string().max(128).refine(hasText, 'Provide a non-empty request ID');

const sourceNoteIds = z.array(draftId).max(8);
export const saveAgentNoteInput = z.object({
  content: draftContent,
  type: draftType,
  sourceIds: sourceNoteIds,
  requestId: agentRequestId,
});

export const proposeNoteInput = saveAgentNoteInput.extend({
  type: draftType.optional().describe('Defaults to note for a standalone proposal. For task replies, use the assigned type or omit it.'),
  sourceIds: sourceNoteIds.optional().describe('Up to eight owned source note IDs. For task replies, use the assigned sources in order or omit them.'),
  taskId: draftId.describe('ID from listTasks. Requires the agent connection assigned to the task.').optional(),
});

type DraftDatabase = Pick<PrismaClient, '$transaction' | 'agentDraft'>;
type NoteSave = z.output<typeof saveAgentNoteInput>;
type ProposalInput = z.output<typeof proposeNoteInput>;

export function requireDraftAccountId(id: string | number | undefined) {
  const result = draftId.safeParse(typeof id === 'string' ? Number(id) : id);
  if (!result.success) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Authentication required' });
  }
  return result.data;
}

export function agentDraftError(error: unknown) {
  if (error instanceof TRPCError) return error;
  return new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Unable to process the draft. Try again.' });
}

export function submitAgentDraft(db: DraftDatabase, accountId: number, input: ProposalInput, origin?: { id: number; name: string }) {
  const { content, requestId, taskId } = input;
  if (taskId !== undefined && !origin) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'The assigned agent connection is required to reply to a task' });
  }

  const requestedSources = input.sourceIds && [...new Set(input.sourceIds)];
  const originId = origin?.id ?? 0;
  return db.$transaction(async (tx) => {
    const task = origin && taskId !== undefined ? await lockTaskForReply(tx, accountId, origin.id, taskId) : null;
    if (task && ((input.type !== undefined && input.type !== task.type) ||
        (requestedSources !== undefined && !sameSourceIds(requestedSources, task.sourceIds)))) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Reply sources and type must match the assigned task' });
    }
    const type = task?.type ?? input.type ?? 'note';
    const sourceIds = task?.sourceIds ?? requestedSources ?? [];

    if (!task?.closedAt) {
      const { count } = await tx.agentDraft.createMany({
        data: { content, requestId, taskId, accountId, type, sourceIds, originId, agentName: origin?.name ?? null },
        skipDuplicates: true,
      });
      if (count && !task) await checkSourceNotes(tx, accountId, sourceIds, 'owned');
    }

    const draft = await tx.agentDraft.findUnique({
      where: { accountId_originId_requestId: { accountId, originId, requestId } },
      select: { id: true, content: true, type: true, sourceIds: true, taskId: true },
    });
    if (!draft) throw new TRPCError({ code: 'CONFLICT', message: 'This task is already closed' });
    if (draft.taskId !== (taskId ?? null) || draft.content !== content || draft.type !== type ||
        !sameSourceIds(draft.sourceIds, sourceIds)) {
      throw new TRPCError({ code: 'CONFLICT', message: 'This request ID already belongs to a different proposal' });
    }
    if (task) {
      await checkSourceNotes(tx, accountId, sourceIds, 'owned');
      if (!task.closedAt) await tx.agentTask.update({ where: { id: task.id }, data: { closedAt: new Date() } });
    }
    return { draftId: draft.id };
  }, { isolationLevel: 'ReadCommitted' });
}

function draftNotFound() {
  return new TRPCError({ code: 'NOT_FOUND', message: 'Draft not found' });
}

export async function dismissAgentDraft(db: DraftDatabase, accountId: number, id: number) {
  const where = { id, accountId };
  const result = await db.agentDraft.updateMany({ where: { ...where, status: 'pending' }, data: { status: 'dismissed' } });
  if (result.count) return;

  const draft = await db.agentDraft.findFirst({ where, select: { status: true } });
  if (!draft) throw draftNotFound();
  if (draft.status !== 'dismissed') {
    throw new TRPCError({ code: 'CONFLICT', message: 'This draft was already accepted' });
  }
}

export function acceptAgentDraft(db: DraftDatabase, accountId: number, input: {
  id: number;
  content: string;
  type: z.infer<typeof draftType>;
}) {
  return db.$transaction(async (tx) => {
    const where = { id: input.id, accountId };
    // Claim the draft in the same transaction as the note. A failed write rolls back the claim.
    const claimed = await tx.agentDraft.updateMany({ where: { ...where, status: 'pending' }, data: { status: 'accepted' } });
    const draft = await tx.agentDraft.findFirst({
      where,
      select: { status: true, noteId: true, sourceIds: true, agentName: true },
    });
    if (!draft) throw draftNotFound();
    if (!claimed.count) {
      if (draft.status === 'accepted' && draft.noteId !== null) {
        const note = await tx.notes.findFirst({
          where: { id: draft.noteId, accountId, isRecycle: false },
          select: { content: true, type: true },
        });
        const type = input.type === 'todo' ? NoteType.TODO : NoteType.NOTE;
        if (note?.content === input.content && note.type === type) return { noteId: draft.noteId };
        throw new TRPCError({ code: 'CONFLICT', message: 'This draft has already been saved with different content' });
      }
      throw new TRPCError({
        code: 'CONFLICT',
        message: draft.status === 'dismissed' ? 'This draft was dismissed' : 'The note created from this draft is unavailable',
      });
    }

    await checkSourceNotes(tx, accountId, draft.sourceIds, 'owned');
    const created = await createReviewedNote(tx, accountId, { ...input, sourceIds: draft.sourceIds }, 'mcp', draft.agentName);
    await tx.agentDraft.update({ where, data: { noteId: created.id } });
    return { noteId: created.id, created };
  }, { isolationLevel: 'ReadCommitted' });
}

export function saveAgentNote(db: Pick<PrismaClient, '$transaction'>, accountId: number, input: NoteSave) {
  const { content, type, requestId } = input;
  const sourceIds = [...new Set(input.sourceIds)];
  return db.$transaction(tx =>
    createNoteOnce(tx, accountId, requestId, [content, type, sourceIds], async () => {
      await checkSourceNotes(tx, accountId, sourceIds, 'readable');
      return createReviewedNote(tx, accountId, { content, type, sourceIds }, 'keepmemo');
    }), { isolationLevel: 'ReadCommitted' });
}

async function createReviewedNote(
  tx: Prisma.TransactionClient,
  accountId: number,
  { content, type, sourceIds }: Omit<NoteSave, 'requestId'>,
  agentSource: 'mcp' | 'keepmemo',
  agentName?: string | null,
) {
  const note = await tx.notes.create({
    data: {
      accountId,
      content,
      type: type === 'todo' ? NoteType.TODO : NoteType.NOTE,
      metadata: { agentSource, ...(agentName && { agentName }) },
    },
    select: { id: true, content: true, createdAt: true, updatedAt: true },
  });
  await linkNoteTags(tx, getNoteTagTree(content), accountId, note.id);
  await addNoteReferences(tx, note.id, sourceIds);
  return note;
}

export function getNoteTagTree(content: string | null) {
  const withoutCodeBlocks = `${content?.replace(/\\/g, '') ?? ''} `.replace(/```[\s\S]*?```/g, '');
  const hashtags = withoutCodeBlocks.match(/(?<!:\/\/)(?<=\s|^)#[^\s#]+(?=\s|$)/g) ?? [];
  return helper.buildHashTagTreeFromHashString(hashtags);
}

export async function linkNoteTags(
  db: Pick<Prisma.TransactionClient, 'tag' | 'tagsToNote'>,
  tagTree: TagTreeNode[],
  accountId: number,
  noteId: number,
  parent = 0,
): Promise<Prisma.tagCreateManyInput[]> {
  const linkedTags: Prisma.tagCreateManyInput[] = [];
  for (const node of tagTree) {
    const where = { name: node.name, parent, accountId };
    const tag = await db.tag.findFirst({ where }) ?? await db.tag.create({ data: where });
    const relation = { tagId: tag.id, noteId };
    if (!await db.tagsToNote.findFirst({ where: relation })) {
      await db.tagsToNote.create({ data: relation });
    }
    if (node.children) linkedTags.push(...await linkNoteTags(db, node.children, accountId, noteId, tag.id));
    linkedTags.push(tag);
  }
  return linkedTags;
}

export async function validateUpsertReferences(tx: Pick<Prisma.TransactionClient, '$queryRaw'>, accountId: number, references: number[] | undefined) {
  if (references === undefined) return;
  const uniqueReferences = [...new Set(references)];
  await checkSourceNotes(tx, accountId, uniqueReferences, 'readable');
  return uniqueReferences;
}

type ReferenceWriter = Pick<Prisma.TransactionClient, 'noteReference'>;

export async function addNoteReferences(db: ReferenceWriter, noteId: number, references: number[]) {
  if (references.length) {
    await db.noteReference.createMany({
      data: references.map((toNoteId) => ({ fromNoteId: noteId, toNoteId })),
      skipDuplicates: true,
    });
  }
}

export async function replaceNoteReferences(db: ReferenceWriter, noteId: number, references: number[]) {
  await db.noteReference.deleteMany({
    where: {
      fromNoteId: noteId,
      ...(references.length > 0 && { toNoteId: { notIn: references } }),
    },
  });
  await addNoteReferences(db, noteId, references);
}
