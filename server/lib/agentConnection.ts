import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../prisma';

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const LAST_USED_INTERVAL_MS = 60_000;
export const connectionFields = { id: true, name: true, taskOnly: true, lastUsedAt: true, createdAt: true } as const;

export async function createAgentConnection(accountId: number, name: string, taskOnly = true) {
  const token = 'km_' + randomBytes(32).toString('hex');
  const connection = await prisma.agentConnection.create({
    data: { accountId, name, taskOnly, tokenHash: digest(token) },
    select: connectionFields,
  });
  return { ...connection, token };
}

// These opaque credentials are only accepted at the MCP transport boundary.
export async function resolveAgentConnection(token: string) {
  if (!/^km_[0-9a-f]{64}$/.test(token)) return null;
  const connection = await prisma.agentConnection.findUnique({
    where: { tokenHash: digest(token) },
    select: { id: true, name: true, accountId: true, taskOnly: true, lastUsedAt: true },
  });
  if (!connection) return null;

  const lastUsedAt = new Date();
  const cutoff = new Date(lastUsedAt.getTime() - LAST_USED_INTERVAL_MS);
  if (connection.lastUsedAt === null || connection.lastUsedAt <= cutoff) {
    await prisma.agentConnection.updateMany({
      where: { id: connection.id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lte: cutoff } }] },
      data: { lastUsedAt },
    });
  }

  const id = String(connection.accountId);
  return {
    id, role: 'user' as const, connectionName: connection.name,
    connectionId: connection.id,
    taskOnly: connection.taskOnly,
    token: '',
  };
}
