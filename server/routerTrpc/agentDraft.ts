import { TRPCError } from '@trpc/server';
import { z } from 'zod/v3';
import { authProcedure, demoAuthMiddleware, router } from '../middleware';
import { prisma } from '../prisma';
import type { Context } from '../context';
import { getGlobalConfig } from './config';
import { AiService } from '../aiServer';
import {
  acceptAgentDraft,
  agentDraftError,
  dismissAgentDraft,
  draftContent,
  draftId,
  draftType,
  requireDraftAccountId,
  saveAgentNote,
  saveAgentNoteInput,
} from '../lib/agentDraft';

const reviewProcedure = authProcedure.use(({ ctx, next }) => {
  // The login token carries this boolean even for accounts with 2FA disabled.
  if (typeof ctx.twoFactorVerified !== 'boolean' || ctx.permissions !== undefined) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Sign in to review drafts' });
  }
  return next({ ctx: { accountId: requireDraftAccountId(ctx.id) } });
});

async function runReview<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    throw agentDraftError(error);
  }
}

async function finishSave(ctx: Context, result: Awaited<ReturnType<typeof saveAgentNote>>) {
  // Only the winning transaction gets a new note to index. A retry only returns its ID.
  const { noteId, created } = result;
  if (created) {
    try {
      const config = await getGlobalConfig({ ctx });
      if (config.embeddingModelId) {
        void AiService.embeddingUpsert({
          id: noteId, content: created.content, type: 'insert',
          createTime: created.createdAt, updatedAt: created.updatedAt,
        });
      }
    } catch {
      console.warn('Unable to schedule indexing for the newly saved note');
    }
  }
  return { noteId };
}

const draftListItem = z.object({
  id: draftId,
  agentName: z.string().nullable(),
  content: z.string(),
  type: draftType,
  sourceIds: z.array(draftId),
  createdAt: z.date(),
  task: z.object({
    instruction: z.string(),
    includeTranscripts: z.boolean(),
    connectionId: draftId.nullable(),
    previousDraftId: draftId.nullable(),
    previousReply: z.string().optional(),
  }).nullable(),
});

export const agentDraftRouter = router({
  count: reviewProcedure
    .output(z.number().int().nonnegative())
    .query(({ ctx }) => runReview(() => prisma.agentDraft.count({
      where: { accountId: ctx.accountId, status: 'pending' },
    }))),

  list: reviewProcedure
    .output(z.array(draftListItem))
    .query(({ ctx }) => runReview(async () => {
      const drafts = await prisma.agentDraft.findMany({
        where: { accountId: ctx.accountId, status: 'pending' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, agentName: true, content: true, type: true, sourceIds: true, createdAt: true,
          task: {
            select: {
              instruction: true, includeTranscripts: true, connectionId: true, previousDraftId: true,
              previousDraft: { select: { accountId: true, content: true } },
            },
          },
        },
      });
      // Preserve the original reply on a follow-up even after the earlier draft has left the inbox.
      return drafts.map(draft => {
        if (!draft.task) return { ...draft, task: null };
        const { previousDraft, ...task } = draft.task;
        const previousReply = previousDraft?.accountId === ctx.accountId ? previousDraft.content : undefined;
        return { ...draft, task: { ...task, ...(previousReply && { previousReply }) } };
      });
    })),

  dismiss: reviewProcedure.use(demoAuthMiddleware)
    .input(z.object({ id: draftId }))
    .mutation(({ ctx, input }) => runReview(() => dismissAgentDraft(prisma, ctx.accountId, input.id))),

  accept: reviewProcedure.use(demoAuthMiddleware)
    .input(z.object({ id: draftId, content: draftContent, type: draftType }))
    .mutation(({ ctx, input }) => runReview(async () => finishSave(ctx, await acceptAgentDraft(prisma, ctx.accountId, input)))),

  save: reviewProcedure.use(demoAuthMiddleware)
    .input(saveAgentNoteInput)
    .mutation(({ ctx, input }) => runReview(async () => finishSave(ctx, await saveAgentNote(prisma, ctx.accountId, input)))),
});
