import { TRPCError } from '@trpc/server';
import { z } from 'zod/v3';
import { authProcedure, demoAuthMiddleware, router } from '../middleware';
import { agentRequestId, draftId, draftType, requireDraftAccountId } from '../lib/agentDraft';
import { cancelAgentTask, followUpAgentTask, listPendingAgentTasks, sendAgentTask } from '../lib/agentTask';
import { prisma } from '../prisma';

const signedIn = authProcedure.use(({ ctx, next }) => {
  if (typeof ctx.twoFactorVerified !== 'boolean' || ctx.permissions !== undefined) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Sign in to manage agent tasks' });
  }
  return next({ ctx: { accountId: requireDraftAccountId(ctx.id) } });
});

async function runTask<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Unable to process the agent task' });
  }
}

const taskInstruction = z.string().trim().min(1).max(4000).regex(/^[^\0]*$/);

export const agentTaskRouter = router({
  send: signedIn.use(demoAuthMiddleware)
    .input(z.object({
      connectionId: draftId,
      instruction: taskInstruction,
      sourceIds: z.array(draftId).min(1).max(8),
      type: draftType,
      includeTranscripts: z.boolean(),
      requestId: agentRequestId,
    }).strict())
    .mutation(({ ctx, input }) => runTask(() => sendAgentTask(prisma, ctx.accountId, input))),

  followUp: signedIn.use(demoAuthMiddleware)
    .input(z.object({ draftId, instruction: taskInstruction, requestId: agentRequestId }).strict())
    .mutation(({ ctx, input }) => runTask(() => followUpAgentTask(prisma, ctx.accountId, input))),

  list: signedIn.query(({ ctx }) => runTask(() => listPendingAgentTasks(prisma, ctx.accountId))),

  cancel: signedIn.use(demoAuthMiddleware)
    .input(z.object({ id: draftId }))
    .mutation(({ ctx, input }) => runTask(() => cancelAgentTask(prisma, ctx.accountId, input.id))),
});
