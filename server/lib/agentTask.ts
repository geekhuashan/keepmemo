import { Prisma, type agentTask, type AgentDraftStatus, type AgentDraftType, type PrismaClient } from '@prisma/client';
import { TRPCError } from '@trpc/server';

type Transaction = Pick<Prisma.TransactionClient, '$queryRaw'>;
type TaskDatabase = Pick<PrismaClient, 'agentTask'>;
type TaskInput = {
  connectionId: number;
  instruction: string;
  type: AgentDraftType;
  sourceIds: number[];
  includeTranscripts: boolean;
  requestId: string;
};
type FollowUpInput = Pick<TaskInput, 'instruction' | 'requestId'> & { draftId: number };
type QueuedTaskInput = TaskInput & Pick<agentTask, 'previousDraftId'>;

const taskFields = { id: true, instruction: true, type: true, sourceIds: true, includeTranscripts: true } as const;

export function sameSourceIds(left: number[], right: number[]) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export async function checkSourceNotes(
  tx: Transaction,
  accountId: number,
  sourceIds: number[],
  access: 'owned' | 'readable',
) {
  if (!sourceIds.length) return;
  const internalShare = access === 'readable' ? Prisma.sql`
    OR EXISTS (
      SELECT 1 FROM "noteInternalShare" s
      WHERE s."noteId" = n."id" AND s."accountId" = ${accountId}
      FOR SHARE
    )
  ` : Prisma.empty;
  // Keep ownership and recycle status stable until the references are committed.
  const sources = await tx.$queryRaw<{ id: number }[]>`
    SELECT n."id" FROM "notes" n
    WHERE n."isRecycle" = false AND n."id" IN (${Prisma.join(sourceIds)})
      AND (n."accountId" = ${accountId} ${internalShare})
    ORDER BY n."id" FOR SHARE OF n
  `;
  if (sources.length !== sourceIds.length) {
    throw new TRPCError({
      code: access === 'owned' ? 'BAD_REQUEST' : 'FORBIDDEN',
      message: 'One or more source notes are unavailable',
    });
  }
}

function taskUnavailable() {
  return new TRPCError({ code: 'NOT_FOUND', message: 'Agent task is unavailable' });
}

async function lockConnection(tx: Transaction, accountId: number, connectionId: number) {
  const [connection] = await tx.$queryRaw<{ name: string }[]>`
    SELECT "name" FROM "agentConnection" WHERE "id" = ${connectionId} AND "accountId" = ${accountId}
    FOR KEY SHARE
  `;
  if (!connection) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent connection is unavailable' });
  return connection;
}

export async function lockTaskForReply(tx: Transaction, accountId: number, connectionId: number, taskId: number) {
  // Match the connection-then-task lock order used when deleting a connection.
  await lockConnection(tx, accountId, connectionId);
  const [task] = await tx.$queryRaw<Pick<agentTask, 'id' | 'sourceIds' | 'type' | 'closedAt'>[]>`
    SELECT "id", "sourceIds", "type", "closedAt" FROM "agentTask"
    WHERE "id" = ${taskId} AND "accountId" = ${accountId} AND "connectionId" = ${connectionId}
    FOR UPDATE
  `;
  if (!task) throw taskUnavailable();
  return task;
}

export async function lockPendingTaskForContext(tx: Transaction, accountId: number, connectionId: number, taskId: number) {
  await lockConnection(tx, accountId, connectionId);
  // Serialize the first-read update with replies, other reads and cancellation.
  const [task] = await tx.$queryRaw<Pick<agentTask, 'sourceIds' | 'includeTranscripts' | 'firstReadAt' | 'previousDraftId'>[]>`
    SELECT "sourceIds", "includeTranscripts", "firstReadAt", "previousDraftId" FROM "agentTask"
    WHERE "id" = ${taskId} AND "accountId" = ${accountId} AND "connectionId" = ${connectionId} AND "closedAt" IS NULL
    FOR NO KEY UPDATE
  `;
  return task;
}

async function enqueueAgentTask(
  tx: Prisma.TransactionClient,
  accountId: number,
  input: QueuedTaskInput,
  agentName: string,
  allowCreate = true,
) {
  const sourceIds = [...new Set(input.sourceIds)];
  const where = { accountId_requestId: { accountId, requestId: input.requestId } };

  if (allowCreate) {
    const { count } = await tx.agentTask.createMany({
      data: { ...input, accountId, sourceIds, agentName },
      skipDuplicates: true,
    });
    if (count) await checkSourceNotes(tx, accountId, sourceIds, 'owned');
  }

  const task = await tx.agentTask.findUnique({ where, select: { ...taskFields, connectionId: true, previousDraftId: true } });
  if (!task) throw new TRPCError({ code: 'CONFLICT', message: 'This draft is no longer pending' });
  if (task.connectionId !== input.connectionId || task.previousDraftId !== input.previousDraftId ||
      task.instruction !== input.instruction || task.type !== input.type ||
      task.includeTranscripts !== input.includeTranscripts || !sameSourceIds(task.sourceIds, sourceIds)) {
    throw new TRPCError({ code: 'CONFLICT', message: 'This request ID already belongs to a different task' });
  }
  return { id: task.id };
}

export function sendAgentTask(db: Pick<PrismaClient, '$transaction'>, accountId: number, input: TaskInput) {
  return db.$transaction(async (tx) => {
    const connection = await lockConnection(tx, accountId, input.connectionId);
    return enqueueAgentTask(tx, accountId, { ...input, previousDraftId: null }, connection.name);
  }, { isolationLevel: 'ReadCommitted' });
}

export function followUpAgentTask(
  db: Pick<PrismaClient, '$transaction'>,
  accountId: number,
  { draftId, instruction, requestId }: FollowUpInput,
) {
  return db.$transaction(async (tx) => {
    const original = await tx.agentTask.findFirst({
      where: { accountId, connectionId: { not: null }, draft: { id: draftId, accountId } },
      select: { id: true, connectionId: true, sourceIds: true, includeTranscripts: true, type: true },
    });
    if (original?.connectionId == null) throw taskUnavailable();
    const { connectionId, sourceIds, includeTranscripts, type } = original;
    const connection = await lockConnection(tx, accountId, connectionId);

    // Serialize the eligibility check with acceptance and dismissal without updating the old draft.
    const [draft] = await tx.$queryRaw<{ status: AgentDraftStatus }[]>`
      SELECT "status" FROM "agentDraft"
      WHERE "id" = ${draftId} AND "accountId" = ${accountId}
        AND "taskId" = ${original.id} AND "originId" = ${connectionId}
      FOR SHARE
    `;
    if (!draft) throw taskUnavailable();

    // A retry can identify a task already sent before the draft was reviewed.
    return enqueueAgentTask(tx, accountId, {
      connectionId, sourceIds, includeTranscripts, type, instruction, requestId, previousDraftId: draftId,
    }, connection.name, draft.status === 'pending');
  }, { isolationLevel: 'ReadCommitted' });
}

export function listPendingAgentTasks(db: TaskDatabase, accountId: number) {
  return db.agentTask.findMany({
    where: { accountId, connectionId: { not: null }, closedAt: null },
    select: { ...taskFields, agentName: true, connectionId: true, createdAt: true, firstReadAt: true, previousDraftId: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

export function listConnectionTasks(
  db: TaskDatabase, accountId: number, connectionId: number, { limit, taskId }: { limit: number; taskId?: number },
) {
  return db.agentTask.findMany({
    where: { accountId, connectionId, closedAt: null, ...(taskId !== undefined && { id: taskId }) },
    select: { ...taskFields, previousDraftId: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: taskId === undefined ? limit : 1,
  });
}

export async function cancelAgentTask(db: TaskDatabase, accountId: number, id: number) {
  const { count } = await db.agentTask.updateMany({
    where: { id, accountId, connectionId: { not: null }, closedAt: null },
    data: { closedAt: new Date() },
  });
  if (!count) throw taskUnavailable();
  return { id };
}
