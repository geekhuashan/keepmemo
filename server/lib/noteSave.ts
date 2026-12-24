import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { TRPCError } from '@trpc/server';

// The receipt and the note are committed together. A concurrent retry waits for
// the first transaction, and only the creator should trigger downstream jobs.
export async function createNoteOnce<T extends { id: number }>(
  tx: Prisma.TransactionClient,
  accountId: number,
  requestId: string,
  payload: unknown,
  create: () => Promise<T>,
): Promise<{ noteId: number; created?: T }> {
  const payloadHash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const key = { accountId, requestId };
  const where = { accountId_requestId: key };
  const claimed = await tx.agentNoteSave.createMany({ data: { ...key, payloadHash }, skipDuplicates: true });
  if (!claimed.count) {
    const saved = await tx.agentNoteSave.findUniqueOrThrow({ where, select: { payloadHash: true, noteId: true } });
    if (saved.payloadHash !== payloadHash) {
      throw new TRPCError({ code: 'CONFLICT', message: 'This request ID already belongs to a different save' });
    }
    if (saved.noteId === null) {
      throw new TRPCError({ code: 'CONFLICT', message: 'The previously saved note is unavailable' });
    }
    return { noteId: saved.noteId };
  }

  const created = await create();
  await tx.agentNoteSave.update({ where, data: { noteId: created.id } });
  return { noteId: created.id, created };
}
