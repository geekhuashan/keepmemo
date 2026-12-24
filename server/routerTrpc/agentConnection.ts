import { TRPCError } from '@trpc/server';
import { z } from 'zod/v3';
import { authProcedure, router, demoAuthMiddleware } from '../middleware';
import { connectionFields, createAgentConnection } from '../lib/agentConnection';
import { getNoteContextTool, searchNotesTool } from '../aiServer/tools/noteReader';
import { draftId } from '../lib/agentDraft';
import { prisma } from '../prisma';

const signedIn = authProcedure.use(({ ctx, next }) => {
  if (ctx.permissions !== undefined || typeof ctx.twoFactorVerified !== 'boolean') {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Sign in to manage connected agents' });
  }
  return next();
});

export const agentConnectionRouter = router({
  search: signedIn
    .input(searchNotesTool.inputSchema.pick({ query: true }))
    .mutation(({ ctx, input }) => searchNotesTool.execute({
      accountId: Number(ctx.id),
      context: { query: input.query, limit: 12 },
    })),

  context: signedIn
    .input(z.object({ noteIds: z.array(draftId).min(1).max(8), includeTranscripts: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const result = await getNoteContextTool.execute({
        accountId: Number(ctx.id),
        context: { ...input, limit: 8, maxChars: 20000 },
      });
      if (!result.success) throw new TRPCError({ code: 'FORBIDDEN', message: result.error });
      return result;
    }),

  list: signedIn.query(({ ctx }) => prisma.agentConnection.findMany({
    where: { accountId: Number(ctx.id) },
    select: connectionFields,
    orderBy: { id: 'desc' },
  })),

  create: signedIn.use(demoAuthMiddleware)
    .input(z.object({ name: z.string().trim().min(1).max(64), taskOnly: z.boolean().optional() }))
    .mutation(({ ctx, input }) => createAgentConnection(Number(ctx.id), input.name, input.taskOnly)),

  revoke: signedIn.use(demoAuthMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await prisma.agentConnection.deleteMany({ where: { id: input.id, accountId: Number(ctx.id) } });
    }),
});
