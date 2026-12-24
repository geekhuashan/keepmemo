import { beforeEach, expect, mock, test } from 'bun:test';
import type { Prisma, agentTask as Task } from '@prisma/client';
import { NoteType } from '../../../shared/lib/types';

type Draft = {
  id: number;
  accountId: number;
  agentName: string | null;
  originId: number;
  requestId: string;
  content: string;
  type: 'note' | 'todo';
  sourceIds: number[];
  status: 'pending' | 'accepted' | 'dismissed';
  noteId: number | null;
  taskId: number | null;
  createdAt: Date;
};
type DraftKey = Pick<Draft, 'id' | 'accountId'>;
type DraftRequest = Pick<Draft, 'accountId' | 'requestId'>;
type ProposalKey = DraftRequest & Pick<Draft, 'originId'>;
type SaveRequest = DraftRequest & { payloadHash: string; noteId: number | null };
type Tag = { id: number; name: string; parent: number; accountId: number };
type WaitingTaskFilter = {
  id?: number;
  accountId: number;
  connectionId: number | { not: null };
  closedAt: null;
};

const fixture = () => ({
  drafts: [] as Draft[],
  saves: [] as SaveRequest[],
  tasks: [] as Task[],
  connections: [
    { id: 9, accountId: 1, name: 'Reading' },
    { id: 10, accountId: 1, name: 'Planner' },
    { id: 19, accountId: 2, name: 'Other' },
  ],
  sources: [
    { id: 11, accountId: 1, isRecycle: false },
    { id: 12, accountId: 1, isRecycle: true },
    { id: 13, accountId: 1, isRecycle: false, isArchived: true },
    { id: 21, accountId: 2, isRecycle: false },
    { id: 22, accountId: 2, isRecycle: false, sharedWith: 1 },
  ],
  notes: [] as (Prisma.notesUncheckedCreateInput & { id: number })[],
  references: [] as { fromNoteId: number; toNoteId: number }[],
  tags: [] as Tag[],
  tagLinks: [] as { tagId: number; noteId: number }[],
});
let state = fixture();
let tail: Promise<unknown> = Promise.resolve();
let failReferences = false;
let failTaskClose = false;
const findDraft = ({ id, accountId }: DraftKey) => state.drafts.find(draft => draft.id === id && draft.accountId === accountId);
const findRequest = ({ accountId, originId, requestId }: ProposalKey) =>
  state.drafts.find(draft => draft.accountId === accountId && draft.originId === originId && draft.requestId === requestId);
const findSave = ({ accountId, requestId }: DraftRequest) => state.saves.find(save => save.accountId === accountId && save.requestId === requestId);
const matchingDrafts = ({ accountId, status }: Pick<Draft, 'accountId' | 'status'>) =>
  state.drafts.filter(draft => draft.accountId === accountId && draft.status === status);
const listDrafts = mock(async ({ where }: { where: Pick<Draft, 'accountId' | 'status'> }) =>
  matchingDrafts(where).reverse().map(draft => {
    const task = state.tasks.find(item => item.id === draft.taskId);
    const previousDraft = state.drafts.find(item => item.id === task?.previousDraftId);
    return { ...draft, task: task ? { ...task, previousDraft } : null };
  }));
const findTaskRequest = ({ accountId, requestId }: DraftRequest) =>
  state.tasks.find(task => task.accountId === accountId && task.requestId === requestId);
const matchesWaitingTask = (task: Task, where: WaitingTaskFilter) =>
  (where.id === undefined || task.id === where.id) && task.accountId === where.accountId && task.closedAt === where.closedAt &&
  (typeof where.connectionId === 'number' ? task.connectionId === where.connectionId : task.connectionId !== null);

const tx = {
  agentDraft: {
    async createMany({ data, skipDuplicates }: {
      data: ProposalKey & Pick<Draft, 'content' | 'type' | 'sourceIds' | 'agentName'> & { taskId?: number };
      skipDuplicates: boolean;
    }) {
      expect(skipDuplicates).toBe(true);
      if (findRequest(data) || (data.taskId !== undefined && state.drafts.some(draft => draft.taskId === data.taskId))) {
        return { count: 0 };
      }
      state.drafts.push({
        ...data, taskId: data.taskId ?? null, id: state.drafts.length + 1, status: 'pending', noteId: null, createdAt: new Date(),
      });
      return { count: 1 };
    },
    async findUnique({ where }: { where: { accountId_originId_requestId: ProposalKey } }) {
      return findRequest(where.accountId_originId_requestId) ?? null;
    },
    async findFirst({ where }: { where: DraftKey }) {
      return findDraft(where) ?? null;
    },
    findMany: listDrafts,
    async count({ where }: { where: Pick<Draft, 'accountId' | 'status'> }) {
      return matchingDrafts(where).length;
    },
    async updateMany({ where, data }: { where: DraftKey & Pick<Draft, 'status'>; data: Pick<Draft, 'status'> }) {
      const draft = findDraft(where);
      if (!draft || draft.status !== where.status) return { count: 0 };
      draft.status = data.status;
      return { count: 1 };
    },
    async update({ where, data }: { where: DraftKey; data: Pick<Draft, 'noteId'> }) {
      Object.assign(findDraft(where)!, data);
    },
  },
  agentNoteSave: {
    async createMany({ data, skipDuplicates }: { data: Omit<SaveRequest, 'noteId'>; skipDuplicates: boolean }) {
      expect(skipDuplicates).toBe(true);
      if (findSave(data)) return { count: 0 };
      state.saves.push({ ...data, noteId: null });
      return { count: 1 };
    },
    async findUniqueOrThrow({ where }: { where: { accountId_requestId: DraftRequest } }) {
      const save = findSave(where.accountId_requestId);
      if (!save) throw new Error('missing save fixture');
      return save;
    },
    async update({ where, data }: { where: { accountId_requestId: DraftRequest }; data: Pick<SaveRequest, 'noteId'> }) {
      Object.assign(findSave(where.accountId_requestId)!, data);
    },
  },
  agentTask: {
    async createMany({ data, skipDuplicates }: {
      data: Omit<Task, 'id' | 'createdAt' | 'closedAt' | 'firstReadAt'>;
      skipDuplicates: boolean;
    }) {
      expect(skipDuplicates).toBe(true);
      if (findTaskRequest(data)) return { count: 0 };
      state.tasks.push({ ...data, id: state.tasks.length + 1, createdAt: new Date(), closedAt: null, firstReadAt: null });
      return { count: 1 };
    },
    async findFirst({ where }: { where: { accountId: number; connectionId: { not: null }; draft: DraftKey } }) {
      const draft = findDraft(where.draft);
      return state.tasks.find(task => task.id === draft?.taskId && task.accountId === where.accountId &&
        task.connectionId !== where.connectionId.not) ?? null;
    },
    async findUnique({ where }: { where: { accountId_requestId: DraftRequest } }) {
      return findTaskRequest(where.accountId_requestId) ?? null;
    },
    async findMany({ where, select, take, orderBy }: {
      where: WaitingTaskFilter;
      select: Partial<Record<keyof Task, boolean>>;
      take?: number;
      orderBy: [{ createdAt: 'asc' | 'desc' }, { id: 'asc' | 'desc' }];
    }) {
      const direction = orderBy[0].createdAt === 'asc' ? 1 : -1;
      return state.tasks.filter(task => matchesWaitingTask(task, where))
        .sort((left, right) => direction * (+left.createdAt - +right.createdAt || left.id - right.id))
        .slice(0, take ?? state.tasks.length)
        .map(task => Object.fromEntries((Object.keys(select) as (keyof Task)[]).map(key => [key, task[key]])));
    },
    async updateMany({ where, data }: { where: WaitingTaskFilter; data: Pick<Task, 'closedAt'> }) {
      const task = state.tasks.find(task => matchesWaitingTask(task, where));
      if (!task) return { count: 0 };
      Object.assign(task, data);
      return { count: 1 };
    },
    async update({ where, data }: { where: { id: number }; data: Pick<Task, 'closedAt'> }) {
      if (failTaskClose) throw new Error('private task instruction');
      Object.assign(state.tasks.find(task => task.id === where.id)!, data);
    },
  },
  async $queryRaw(sql: TemplateStringsArray, ...parameters: unknown[]) {
    const query = sql.join('');
    if (query.includes('FROM "agentConnection"')) {
      expect(query).toContain('FOR KEY SHARE');
      const [connectionId, accountId] = parameters;
      return state.connections.filter(connection => connection.id === connectionId && connection.accountId === accountId);
    }
    if (query.includes('FROM "agentTask"')) {
      expect(query).toContain('FOR UPDATE');
      const [taskId, accountId, connectionId] = parameters;
      return state.tasks.filter(task => task.id === taskId && task.accountId === accountId && task.connectionId === connectionId);
    }
    if (query.includes('FROM "agentDraft"')) {
      expect(query).toContain('FOR SHARE');
      const [id, accountId, taskId, originId] = parameters;
      return state.drafts.filter(draft => draft.id === id && draft.accountId === accountId &&
        draft.taskId === taskId && draft.originId === originId).map(({ status }) => ({ status }));
    }
    const [ids, accountId, internalShare] = parameters as [Prisma.Sql, number, Prisma.Sql];
    expect(query).toContain('"isRecycle" = false');
    expect(query).toContain('FOR SHARE');
    if (internalShare.values.length) {
      expect(internalShare.values).toEqual([accountId]);
      expect(internalShare.sql).toContain('"noteInternalShare"');
    }
    return state.sources.filter(source => !source.isRecycle && ids.values.includes(source.id) && (
      source.accountId === accountId || (internalShare.values.length > 0 && source.sharedWith === accountId)
    ));
  },
  notes: {
    async findFirst({ where }: { where: { id: number; accountId: number; isRecycle: boolean } }) {
      return state.notes.find(note => note.id === where.id && note.accountId === where.accountId &&
        !!note.isRecycle === where.isRecycle) ?? null;
    },
    async create({ data }: { data: Prisma.notesUncheckedCreateInput }) {
      const note = { ...data, id: 100 + state.notes.length };
      state.notes.push(note);
      return note;
    },
  },
  noteReference: {
    async createMany({ data }: { data: typeof state.references }) {
      if (failReferences) throw new Error('private draft text and credential');
      state.references.push(...data);
    },
  },
  tag: {
    async findFirst({ where }: { where: Omit<Tag, 'id'> }) {
      return state.tags.find(tag => tag.accountId === where.accountId && tag.name === where.name && tag.parent === where.parent);
    },
    async create({ data }: { data: Omit<Tag, 'id'> }) {
      const tag = { ...data, id: state.tags.length + 1 };
      state.tags.push(tag);
      return tag;
    },
  },
  tagsToNote: {
    async findFirst({ where }: { where: (typeof state.tagLinks)[number] }) {
      return state.tagLinks.find(link => link.tagId === where.tagId && link.noteId === where.noteId);
    },
    async create({ data }: { data: (typeof state.tagLinks)[number] }) {
      state.tagLinks.push(data);
    },
  },
};

// Serialize mock writes and roll back on failure, as the real transactions do for one draft.
function transaction<T>(operation: (client: typeof tx) => Promise<T>, options: { isolationLevel: string }) {
  expect(options.isolationLevel).toBe('ReadCommitted');
  const result = tail.then(async () => {
    const previous = structuredClone(state);
    try {
      return await operation(tx);
    } catch (error) {
      state = previous;
      throw error;
    }
  });
  tail = result.catch(() => undefined);
  return result;
}

mock.module('../../prisma', () => ({
  prisma: {
    $transaction: transaction,
    agentDraft: {
      ...tx.agentDraft,
      updateMany: (args: Parameters<typeof tx.agentDraft.updateMany>[0]) =>
        transaction(client => client.agentDraft.updateMany(args), { isolationLevel: 'ReadCommitted' }),
    },
    agentTask: {
      ...tx.agentTask,
      updateMany: (args: Parameters<typeof tx.agentTask.updateMany>[0]) =>
        transaction(client => client.agentTask.updateMany(args), { isolationLevel: 'ReadCommitted' }),
    },
    agentConnection: {
      deleteMany: ({ where }: { where: { id: number; accountId: number } }) => transaction(async () => {
        const connection = state.connections.find(item => item.id === where.id && item.accountId === where.accountId);
        if (!connection) return { count: 0 };
        state.connections = state.connections.filter(item => item.id !== connection.id);
        // Mirror the agentTask connection foreign key when this fixture revokes a connection.
        for (const task of state.tasks) if (task.connectionId === connection.id) task.connectionId = null;
        return { count: 1 };
      }, { isolationLevel: 'ReadCommitted' }),
    },
  },
}));

const embeddingUpsert = mock(async () => ({ ok: true }));
mock.module('../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({ embeddingModelId: 1 }) }));
mock.module('../../aiServer', () => ({ AiService: { embeddingUpsert } }));

const { agentDraftRouter } = await import('../../routerTrpc/agentDraft');
const { agentTaskRouter } = await import('../../routerTrpc/agentTask');
const { agentConnectionRouter } = await import('../../routerTrpc/agentConnection');
const { listTasksTool } = await import('../../aiServer/tools/listTasks');
const { proposeNoteTool } = await import('../../aiServer/tools/proposeNote');
const context = { id: '1', sub: '1', name: 'owner', role: 'user', iat: 0, exp: 0 };
const ownerLogin = { ...context, twoFactorVerified: false };
const otherLogin = { ...context, id: '2', sub: '2', twoFactorVerified: true };
const owner = agentDraftRouter.createCaller(ownerLogin);
const other = agentDraftRouter.createCaller(otherLogin);
const ownerTasks = agentTaskRouter.createCaller(ownerLogin);
const otherTasks = agentTaskRouter.createCaller(otherLogin);
const propose = (context: unknown, accountId = 1) => proposeNoteTool.execute({ context, accountId });
const proposal = { content: 'Proposal', requestId: 'proposal-1', sourceIds: [11] };
const assignedOrigin = { id: 9, name: 'Reading' };
const taskInput = {
  connectionId: assignedOrigin.id, instruction: 'Organize these notes', type: 'todo' as const,
  sourceIds: [13, 11], includeTranscripts: true, requestId: 'send-1',
};
const reply = (context: unknown, origin = assignedOrigin, accountId = 1) => proposeNoteTool.execute({ context, accountId, origin });
const connectionTasks = (id = assignedOrigin.id, accountId = 1, limit = 10) =>
  listTasksTool.execute({ context: { limit }, accountId, origin: { id } });
const followUpInput = { instruction: 'Check the remaining details', requestId: 'follow-up-1' };

async function sendAndReceive(input = taskInput) {
  const { id: taskId } = await ownerTasks.send(input);
  const result = await reply({ taskId, content: 'Previous reply', requestId: `reply-${input.requestId}` });
  if (result.draftId === undefined) throw new Error('Unable to create the reply fixture');
  return { draftId: result.draftId, taskId };
}

beforeEach(() => {
  state = fixture();
  tail = Promise.resolve();
  failReferences = false;
  failTaskClose = false;
  listDrafts.mockClear();
});

test('proposals stay pending and retry by account and request ID', async () => {
  const result = await propose({ ...proposal, sourceIds: [11, 11], accountId: 2 });
  expect(result).toEqual({ success: true, draftId: 1 });
  expect(await propose({ ...proposal, type: 'note' })).toEqual(result);
  for (const changed of [{ content: 'Different' }, { type: 'todo' }, { sourceIds: [] }]) {
    expect(await propose({ ...proposal, ...changed })).toMatchObject({ success: false, code: 'CONFLICT' });
  }
  expect(await propose({ ...proposal, sourceIds: [21] }, 2)).toEqual({ success: true, draftId: 2 });
  expect(await owner.list()).toEqual([{ id: 1, agentName: null, content: 'Proposal', type: 'note', sourceIds: [11], createdAt: expect.any(Date), task: null }]);
  expect(await other.list()).toMatchObject([{ id: 2, sourceIds: [21] }]);
  expect(state.notes).toHaveLength(0);
});

test('two connections can reuse a request ID and cannot spoof each other’s display name', async () => {
  const submit = (id: number, name: string) => proposeNoteTool.execute({
    accountId: 1, context: { ...proposal, agentName: 'forged', originId: 3 }, origin: { id, name },
  });
  expect(await submit(9, 'Reading')).toEqual(await submit(9, 'Reading'));
  await submit(10, 'Planner');
  expect(await owner.list()).toMatchObject([{ agentName: 'Planner' }, { agentName: 'Reading' }]);
});

test('proposals reject missing, recycled, foreign and excessive sources', async () => {
  for (const sourceIds of [[99], [12], [21], [22], Array(9).fill(11)]) {
    expect(await propose({ ...proposal, sourceIds })).toMatchObject({ success: false, code: 'BAD_REQUEST' });
  }
  expect(await propose(proposal, 0)).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  expect(await owner.list()).toEqual([]);
});

test('review requires a login token and is scoped to the draft owner', async () => {
  await propose(proposal);
  const apiToken = agentDraftRouter.createCaller(context);
  const review = { id: 1, content: 'Final', type: 'note' as const };
  await expect(apiToken.list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(apiToken.count()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  const restricted = agentDraftRouter.createCaller({ ...ownerLogin, permissions: ['agentDraft'] });
  await expect(restricted.list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(apiToken.accept(review)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(apiToken.dismiss({ id: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(apiToken.save({ ...proposal, type: 'note' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(other.accept(review)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(other.dismiss({ id: 1 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await owner.list()).toHaveLength(1);
});

test('sending tasks requires a login, a connection you own and one to eight owned sources', async () => {
  const apiToken = agentTaskRouter.createCaller(context);
  await expect(apiToken.send(taskInput)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(apiToken.list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(apiToken.cancel({ id: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  const pendingLogin = agentTaskRouter.createCaller({ ...ownerLogin, requiresTwoFactor: true });
  await expect(pendingLogin.send(taskInput)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  await expect(otherTasks.send(taskInput)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  for (const sourceIds of [[], [0], [12], [21], [22], [99], Array(9).fill(11)]) {
    await expect(ownerTasks.send({ ...taskInput, sourceIds })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  }
  await expect(ownerTasks.send({ ...taskInput, instruction: '   ' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  const forgedFollowUp = { ...taskInput, previousDraftId: 1 };
  await expect(ownerTasks.send(forgedFollowUp)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  expect(state.tasks).toHaveLength(0);
});

test('task sends are idempotent by account and connections receive their own FIFO queue', async () => {
  const [first, retry] = await Promise.all([
    ownerTasks.send({ ...taskInput, sourceIds: [13, 11, 13] }), ownerTasks.send(taskInput),
  ]);
  expect(first).toEqual(retry);
  for (const change of [{ connectionId: 10 }, { sourceIds: [11] }, { includeTranscripts: false }, { instruction: 'Different' }]) {
    await expect(ownerTasks.send({ ...taskInput, ...change })).rejects.toMatchObject({ code: 'CONFLICT' });
  }

  const planner = await ownerTasks.send({ ...taskInput, connectionId: 10, requestId: 'planner' });
  const second = await ownerTasks.send({ ...taskInput, requestId: 'send-2' });
  const independent = await otherTasks.send({ ...taskInput, connectionId: 19, sourceIds: [21] });
  expect(independent.id).not.toBe(first.id);
  const expectedTask = {
    id: first.id, instruction: taskInput.instruction, type: taskInput.type, sourceIds: [13, 11], includeTranscripts: true,
  };
  const activity = { connectionId: assignedOrigin.id, firstReadAt: null, previousDraftId: null };
  expect(await ownerTasks.list()).toEqual([
    { ...expectedTask, ...activity, id: second.id, agentName: 'Reading', createdAt: expect.any(Date) },
    { ...expectedTask, ...activity, id: planner.id, connectionId: 10, agentName: 'Planner', createdAt: expect.any(Date) },
    { ...expectedTask, ...activity, agentName: 'Reading', createdAt: expect.any(Date) },
  ]);
  expect(await otherTasks.list()).toHaveLength(1);
  expect(await connectionTasks(9, 1, 1)).toEqual({ success: true, tasks: [expectedTask] });
  expect(await connectionTasks()).toEqual({ success: true, tasks: [expectedTask, { ...expectedTask, id: second.id }] });
  expect(await connectionTasks(10)).toMatchObject({ tasks: [{ id: planner.id }] });
  expect(await connectionTasks(9, 2)).toEqual({ success: true, tasks: [] });
  expect(await listTasksTool.execute({ context: { limit: 1 }, accountId: 1 })).toMatchObject({ success: false });
});

test('only the assigned connection can return an atomic, idempotent draft with the task sources and type', async () => {
  const { id: taskId } = await ownerTasks.send(taskInput);
  const response = { taskId, content: 'Organized result', requestId: 'reply-1' };
  expect(await propose(response)).toMatchObject({ success: false, code: 'FORBIDDEN' });
  expect(await reply(response, { id: 10, name: 'Planner' })).toMatchObject({ success: false, code: 'NOT_FOUND' });
  expect(await reply(response, { id: 19, name: 'Other' }, 2)).toMatchObject({ success: false, code: 'NOT_FOUND' });
  for (const change of [{ type: 'note' }, { sourceIds: [] }, { sourceIds: [11, 13] }, { sourceIds: [22] }]) {
    expect(await reply({ ...response, ...change })).toMatchObject({ success: false, code: 'BAD_REQUEST' });
  }
  expect(await ownerTasks.list()).toHaveLength(1);

  const [first, second] = await Promise.all([reply(response), reply(response)]);
  expect(first).toEqual({ success: true, draftId: 1 });
  expect(second).toEqual(first);
  expect(await reply({ ...response, type: 'todo', sourceIds: [13, 11] })).toEqual(first);
  expect(await reply({ ...response, content: 'Different' })).toMatchObject({ success: false, code: 'CONFLICT' });
  expect(await reply({ ...response, requestId: 'another-key' })).toMatchObject({ success: false, code: 'CONFLICT' });
  expect(await reply({ ...response, taskId: undefined, type: 'todo', sourceIds: [13, 11] }))
    .toMatchObject({ success: false, code: 'CONFLICT' });
  expect(state.drafts).toHaveLength(1);
  expect(state.drafts[0]).toMatchObject({ taskId, originId: 9, agentName: 'Reading', type: 'todo', sourceIds: [13, 11] });
  expect((await owner.list())[0].task).toEqual({
    instruction: taskInput.instruction, includeTranscripts: true, connectionId: assignedOrigin.id, previousDraftId: null,
  });
  expect(state.notes).toHaveLength(0);
  expect(await ownerTasks.list()).toEqual([]);
  expect(await connectionTasks()).toEqual({ success: true, tasks: [] });

  const later = await ownerTasks.send({ ...taskInput, requestId: 'send-2' });
  expect(await reply({ ...response, taskId: later.id })).toMatchObject({ success: false, code: 'CONFLICT' });
  expect(await ownerTasks.list()).toMatchObject([{ id: later.id }]);
});

test('a follow-up inherits the assigned task and leaves the previous draft pending', async () => {
  const { draftId, taskId } = await sendAndReceive();
  const previous = structuredClone(state.drafts[0]);
  const sources = structuredClone(state.sources);
  const input = { ...followUpInput, draftId };
  const [sent, retry] = await Promise.all([ownerTasks.followUp(input), ownerTasks.followUp(input)]);
  expect(retry).toEqual(sent);
  expect(sent.id).not.toBe(taskId);
  expect(state.tasks).toHaveLength(2);
  expect(state.drafts).toEqual([previous]);
  expect(state.sources).toEqual(sources);
  expect(state.notes).toEqual([]);

  const task = { id: sent.id, instruction: input.instruction, type: 'todo', sourceIds: [13, 11], includeTranscripts: true };
  expect(await ownerTasks.list()).toEqual([
    { ...task, agentName: 'Reading', connectionId: assignedOrigin.id, previousDraftId: draftId, createdAt: expect.any(Date), firstReadAt: null },
  ]);
  const firstReadAt = new Date('2026-12-24T12:00:00Z');
  state.tasks.find(({ id }) => id === sent.id)!.firstReadAt = firstReadAt;
  expect(await ownerTasks.list()).toMatchObject([{ id: sent.id, firstReadAt }]);
  expect(await connectionTasks()).toEqual({ success: true, tasks: [{ ...task, followUp: true }] });
  expect(await connectionTasks(10)).toEqual({ success: true, tasks: [] });
  expect(await connectionTasks(9, 2)).toEqual({ success: true, tasks: [] });

  expect(await reply({ taskId: sent.id, content: 'Next reply', requestId: 'next-reply' })).toEqual({ success: true, draftId: 2 });
  expect(await owner.count()).toBe(2);
  expect(await owner.list()).toMatchObject([
    { id: 2, task: { connectionId: assignedOrigin.id, previousDraftId: draftId, instruction: task.instruction, previousReply: previous.content } },
    { id: draftId, task: { connectionId: assignedOrigin.id, previousDraftId: null } },
  ]);
  await owner.dismiss({ id: draftId });
  expect(await owner.list()).toMatchObject([{ id: 2, task: { previousReply: previous.content } }]);
  state.drafts[0].accountId = 2;
  expect((await owner.list())[0].task).not.toHaveProperty('previousReply');
});

test('only the signed-in owner can follow up on a task reply', async () => {
  const { draftId } = await sendAndReceive();
  const input = { ...followUpInput, draftId };
  const apiToken = agentTaskRouter.createCaller(context);
  const restricted = agentTaskRouter.createCaller({ ...ownerLogin, permissions: ['followUp'] });
  const pendingLogin = agentTaskRouter.createCaller({ ...ownerLogin, requiresTwoFactor: true });
  await expect(apiToken.followUp(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(restricted.followUp(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(pendingLogin.followUp(input)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  await expect(otherTasks.followUp(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await propose(proposal)).toMatchObject({ success: true, draftId: 2 });
  await expect(ownerTasks.followUp({ ...input, draftId: 2 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(ownerTasks.followUp({ ...input, instruction: '   ' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  const overrides = { ...input, connectionId: 10, includeTranscripts: false };
  await expect(ownerTasks.followUp(overrides)).rejects.toMatchObject({ code: 'BAD_REQUEST' });

  const previousDemo = process.env.IS_DEMO;
  try {
    process.env.IS_DEMO = 'true';
    await expect(ownerTasks.followUp(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  } finally {
    if (previousDemo === undefined) delete process.env.IS_DEMO;
    else process.env.IS_DEMO = previousDemo;
  }
  expect(state.tasks).toHaveLength(1);
});

test('follow-up retries conflict with another draft, instruction or plain send using the same request ID', async () => {
  const { draftId } = await sendAndReceive();
  const second = await sendAndReceive({ ...taskInput, requestId: 'send-2' });
  const input = { ...followUpInput, draftId };
  await expect(ownerTasks.followUp({ draftId, requestId: taskInput.requestId, instruction: taskInput.instruction }))
    .rejects.toMatchObject({ code: 'CONFLICT' });
  await ownerTasks.followUp(input);
  await expect(ownerTasks.followUp({ ...input, draftId: second.draftId })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(ownerTasks.followUp({ ...input, instruction: 'Different' })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(ownerTasks.send({ ...taskInput, ...followUpInput })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(state.tasks).toHaveLength(3);
});

test('follow-up creation rolls back for stale sources and revoking the connection ends its queue', async () => {
  const { draftId } = await sendAndReceive({ ...taskInput, includeTranscripts: false });
  const input = { ...followUpInput, draftId };
  state.sources[0].isRecycle = true;
  await expect(ownerTasks.followUp(input)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  expect(state.tasks).toHaveLength(1);
  state.sources[0].isRecycle = false;
  const sent = await ownerTasks.followUp(input);
  expect(await connectionTasks()).toMatchObject({ tasks: [{ id: sent.id, includeTranscripts: false }] });

  await agentConnectionRouter.createCaller(ownerLogin).revoke({ id: assignedOrigin.id });
  await expect(ownerTasks.followUp(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(ownerTasks.followUp({ ...input, requestId: 'after-revoke' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await ownerTasks.list()).toEqual([]);
  expect(await connectionTasks()).toEqual({ success: true, tasks: [] });
  expect(await owner.list()).toMatchObject([{ id: draftId, task: { connectionId: null, previousDraftId: null } }]);
  expect(state.tasks).toHaveLength(2);
});

test.each(['accept', 'dismiss'] as const)('follow-up retries survive %s without re-queuing a canceled task', async review => {
  const { draftId } = await sendAndReceive();
  const input = { ...followUpInput, draftId };
  const sent = await ownerTasks.followUp(input);
  await ownerTasks.cancel(sent);
  expect(await owner.count()).toBe(1);
  const operation = review === 'accept'
    ? owner.accept({ id: draftId, content: 'Edited reply', type: 'todo' })
    : owner.dismiss({ id: draftId });
  const freshInput = { ...input, requestId: 'during-review' };
  const [reviewed, retry, competing] = await Promise.allSettled([
    operation, ownerTasks.followUp(input), ownerTasks.followUp(freshInput),
  ]);
  expect(reviewed.status).toBe('fulfilled');
  expect(retry).toEqual({ status: 'fulfilled', value: sent });
  if (competing.status === 'fulfilled') {
    expect(await ownerTasks.followUp(freshInput)).toEqual(competing.value);
    await ownerTasks.cancel(competing.value);
  } else {
    expect(competing.reason).toMatchObject({ code: 'CONFLICT' });
  }
  await expect(ownerTasks.followUp({ ...input, requestId: 'after-review' })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(await ownerTasks.list()).toEqual([]);
  expect(await owner.count()).toBe(0);
  expect(state.notes).toHaveLength(review === 'accept' ? 1 : 0);
  expect(state.tasks).toHaveLength(competing.status === 'fulfilled' ? 3 : 2);
});

test('missing sources and a failed task close roll back the draft and leave the task retryable', async () => {
  const { id: taskId } = await ownerTasks.send(taskInput);
  const response = { taskId, content: 'Result', requestId: 'retry-this' };
  state.sources[0].isRecycle = true;
  expect(await reply(response)).toMatchObject({ success: false, code: 'BAD_REQUEST' });
  expect(state.drafts).toHaveLength(0);
  state.sources[0].isRecycle = false;

  failTaskClose = true;
  expect(await reply(response)).toEqual({ success: false, code: 'INTERNAL_SERVER_ERROR', error: 'Unable to process the draft. Try again.' });
  expect(state.drafts).toHaveLength(0);
  expect(await ownerTasks.list()).toMatchObject([{ id: taskId }]);

  failTaskClose = false;
  expect(await reply(response)).toEqual({ success: true, draftId: 1 });
  state.sources[0].accountId = 2;
  expect(await reply(response)).toMatchObject({ success: false, code: 'BAD_REQUEST' });
  expect(state.drafts).toHaveLength(1);
});

test('cancellation is account-scoped and cannot race a task into two outcomes', async () => {
  const canceled = await ownerTasks.send(taskInput);
  await expect(otherTasks.cancel(canceled)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const response = { content: 'Result', requestId: 'reply-1' };
  expect(await ownerTasks.cancel(canceled)).toEqual(canceled);
  expect(await reply({ ...response, taskId: canceled.id })).toMatchObject({ success: false, code: 'CONFLICT' });
  expect(state.drafts).toHaveLength(0);

  const returned = await ownerTasks.send({ ...taskInput, requestId: 'send-2' });
  const [cancel, submitted] = await Promise.allSettled([
    ownerTasks.cancel(returned), reply({ ...response, taskId: returned.id }),
  ]);
  if (cancel.status === 'fulfilled') {
    expect(cancel.value).toEqual(returned);
    expect(submitted).toMatchObject({ status: 'fulfilled', value: { success: false, code: 'CONFLICT' } });
    expect(state.drafts).toHaveLength(0);
  } else {
    expect(cancel.reason).toMatchObject({ code: 'NOT_FOUND' });
    expect(submitted).toEqual({ status: 'fulfilled', value: { success: true, draftId: 1 } });
    expect(state.drafts).toHaveLength(1);
  }
  expect(await ownerTasks.list()).toEqual([]);
  expect(await connectionTasks()).toEqual({ success: true, tasks: [] });
});

test('revoking a connection cancels its waiting requests and keeps the results already submitted', async () => {
  const wait = await ownerTasks.send(taskInput);
  const completed = await ownerTasks.send({ ...taskInput, requestId: 'completed' });
  const otherConnectionTask = await ownerTasks.send({ ...taskInput, connectionId: 10, requestId: 'planner' });
  const response = { taskId: completed.id, requestId: 'reply-1', content: 'Keep for review' };
  expect(await reply(response)).toEqual({ success: true, draftId: 1 });

  const connections = agentConnectionRouter.createCaller(ownerLogin);
  await connections.revoke({ id: taskInput.connectionId });
  expect(await ownerTasks.list()).toMatchObject([{ id: otherConnectionTask.id, agentName: 'Planner' }]);
  expect(await connectionTasks()).toEqual({ success: true, tasks: [] });
  await expect(ownerTasks.send(taskInput)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(ownerTasks.cancel(wait)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await reply({ ...response, taskId: wait.id })).toMatchObject({ success: false, code: 'NOT_FOUND' });
  expect(await reply(response)).toMatchObject({ success: false, code: 'NOT_FOUND' });
  expect(await owner.list()).toMatchObject([{ id: 1, agentName: 'Reading', content: response.content, sourceIds: [13, 11] }]);
  expect(state.drafts).toHaveLength(1);
});

test('count only counts this account’s pending drafts and never loads their bodies', async () => {
  await propose(proposal);
  await propose({ ...proposal, requestId: 'proposal-2' });
  await propose({ ...proposal, sourceIds: [21] }, 2);
  await owner.dismiss({ id: 1 });
  expect(await owner.count()).toBe(1);
  expect(await other.count()).toBe(1);
  expect(listDrafts).not.toHaveBeenCalled();
});

test('two competing approvals use the first edited content and create a single linked task', async () => {
  await propose(proposal);
  const sources = structuredClone(state.sources);
  const first = { id: 1, content: 'Edited #work/plan', type: 'todo' as const };
  const second = { id: 1, content: 'Second edit', type: 'note' as const };
  embeddingUpsert.mockClear();
  const [accepted, conflicted] = await Promise.allSettled([owner.accept(first), owner.accept(second)]);
  expect(accepted).toEqual({ status: 'fulfilled', value: { noteId: 100 } });
  expect(conflicted).toMatchObject({ status: 'rejected', reason: { code: 'CONFLICT' } });
  expect(await owner.accept(first)).toEqual({ noteId: 100 });
  await expect(owner.accept({ ...first, type: 'note' })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(owner.accept({ ...first, content: 'New text' })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(embeddingUpsert).toHaveBeenCalledTimes(1);
  expect(state.notes).toEqual([{ id: 100, accountId: 1, content: first.content, type: NoteType.TODO, metadata: { agentSource: 'mcp' } }]);
  expect(state.references).toEqual([{ fromNoteId: 100, toNoteId: 11 }]);
  expect(state.tags).toEqual([
    { id: 1, accountId: 1, name: 'work', parent: 0 },
    { id: 2, accountId: 1, name: 'plan', parent: 1 },
  ]);
  expect(state.tagLinks).toEqual([{ tagId: 1, noteId: 100 }, { tagId: 2, noteId: 100 }]);
  expect(state.sources).toEqual(sources);
  await expect(owner.dismiss({ id: 1 })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(await owner.list()).toEqual([]);
});

test('a dismissal wins once and a proposal replay cannot reopen it', async () => {
  const result = await propose(proposal);
  const [dismissed, accepted] = await Promise.allSettled([
    owner.dismiss({ id: 1 }),
    owner.accept({ id: 1, content: 'Edited', type: 'note' }),
  ]);
  expect(dismissed.status).toBe('fulfilled');
  expect(accepted).toMatchObject({ status: 'rejected', reason: { code: 'CONFLICT' } });
  await owner.dismiss({ id: 1 });
  expect(await propose(proposal)).toEqual(result);
  expect(await owner.list()).toEqual([]);
  expect(state.notes).toHaveLength(0);
});

test('stale sources and failed reference writes leave the draft pending and retryable', async () => {
  await propose(proposal);
  const edit = { id: 1, content: 'Edited #work', type: 'note' as const };
  state.sources[0].isRecycle = true;
  await expect(owner.accept(edit)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  expect(await owner.list()).toHaveLength(1);

  state.sources[0].isRecycle = false;
  failReferences = true;
  await expect(owner.accept(edit)).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR', message: 'Unable to process the draft. Try again.' });
  expect(await owner.list()).toHaveLength(1);
  expect(state.notes).toHaveLength(0);
  expect(state.tags).toHaveLength(0);

  failReferences = false;
  expect(await owner.accept(edit)).toEqual({ noteId: 100 });
  expect(state.notes[0].type).toBe(NoteType.NOTE);
  expect(await owner.list()).toEqual([]);
});

test('direct saves create one linked note per account and never change pending drafts', async () => {
  await propose(proposal);
  const input = { ...proposal, type: 'todo' as const, content: 'Saved #work', sourceIds: [11, 22, 11] };
  const [first, retry] = await Promise.all([owner.save(input), owner.save({ ...input, sourceIds: [11, 22] })]);
  expect(first).toEqual({ noteId: 100 });
  expect(retry).toEqual(first);
  expect(state.notes).toEqual([{
    id: 100, accountId: 1, content: input.content, type: NoteType.TODO, metadata: { agentSource: 'keepmemo' },
  }]);
  expect(state.references).toEqual([{ fromNoteId: 100, toNoteId: 11 }, { fromNoteId: 100, toNoteId: 22 }]);
  expect(await owner.count()).toBe(1);
  expect(await owner.list()).toMatchObject([{ id: 1, content: proposal.content }]);

  await expect(owner.save({ ...input, content: 'A different edit' })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(await other.save({ ...input, sourceIds: [] })).toEqual({ noteId: 101 });
  expect(await other.count()).toBe(0);
});

test('a rejected or failed direct save can retry with the same request ID', async () => {
  const input = { ...proposal, type: 'note' as const };
  await expect(owner.save({ ...input, sourceIds: [21] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state.saves).toEqual([]);

  failReferences = true;
  await expect(owner.save(input)).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
  expect(state.saves).toEqual([]);
  expect(state.notes).toEqual([]);

  failReferences = false;
  expect(await owner.save(input)).toEqual({ noteId: 100 });
  expect(await owner.count()).toBe(0);
  state.saves[0].noteId = null;
  await expect(owner.save(input)).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(state.notes).toHaveLength(1);
});
