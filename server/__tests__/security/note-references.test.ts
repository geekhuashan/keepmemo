import { beforeEach, expect, mock, spyOn, test } from 'bun:test';
import type { EmbeddingModelV1 } from '@ai-sdk/provider';
import type { notes, noteReference, Prisma } from '@prisma/client';
import { RuntimeContext } from '@mastra/core/di';

type FixtureNote = notes & { internalShares: { accountId: number; canEdit: boolean }[] };

const date = new Date('2025-01-01T00:00:00Z');
const password = '123456';
const shared = [{ accountId: 1, canEdit: false }];
const publicShare = (url: string) => ({ isShare: true, shareEncryptedUrl: url });

let notesById: Map<number, FixtureNote>;
let edges: noteReference[];
let inTransaction = false;

function note(id: number, accountId: number, overrides: Partial<FixtureNote> = {}): FixtureNote {
  return {
    id, accountId, content: `note ${id}`, createdAt: date, updatedAt: date, type: 1,
    isArchived: false, isTop: false, isReviewed: false, isRecycle: false, isShare: false,
    sharePassword: '', shareEncryptedUrl: null, shareExpiryDate: null,
    shareMaxView: null, shareViewCount: null, sortOrder: 0, metadata: null, internalShares: [],
    ...overrides,
  };
}

beforeEach(() => {
  notesById = new Map([
    note(10, 2, { internalShares: [{ accountId: 1, canEdit: true }], ...publicShare('shared-result'), sharePassword: password }),
    note(11, 2),
    note(12, 2, { internalShares: shared }),
    note(13, 1),
    note(14, 1, { isRecycle: true }),
    note(15, 3, publicShare('public-source')),
    note(16, 2, { ...publicShare('locked-source'), sharePassword: password }),
    note(17, 2, { ...publicShare('expired-source'), shareExpiryDate: date }),
    note(18, 2, { ...publicShare('trashed-source'), isRecycle: true }),
    note(19, 2, { isShare: true }),
    note(20, 2),
    note(21, 2, { internalShares: shared }),
    note(22, 1),
    note(23, 2, publicShare('public-backlink')),
    note(24, 2, { ...publicShare('future source'), shareExpiryDate: new Date(Date.now() + 60 * 60 * 1000) }),
  ].map(row => [row.id, row]));
  edges = [
    ...[11, 12, 13, 14, 15, 16, 17, 18, 19, 24].map(id => [10, id]),
    ...[20, 21, 22, 23, 14].map(id => [id, 10]),
    [13, 11], [13, 12], [13, 14], [20, 13], [22, 13], [14, 13],
  ].map(([fromNoteId, toNoteId], index) => ({
    id: index + 1, fromNoteId, toNoteId, createdAt: new Date(+date + index * 1000),
  }));
  sendWebhook.mockClear();
  createReference.mockClear();
  vectorQuery.mockClear();
  modelStream.mockClear();
  commentAgent.mockClear();
  commentGenerate.mockClear();
  createComment.mockClear();
});

function matches(row: Record<string, any>, where: object = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'AND') return value.every((filter: object) => matches(row, filter));
    if (key === 'OR') return value.some((filter: object) => matches(row, filter));
    if (key === 'fromNote' || key === 'toNote') return matches(notesById.get(row[`${key}Id`])!, value);
    if (key === 'internalShares') return row.internalShares.some((share: object) => matches(share, value.some));
    if (value && typeof value === 'object') {
      if ('in' in value) return value.in.includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
      if ('gt' in value) return row[key] != null && row[key] > value.gt;
      if ('contains' in value) return row[key].toLowerCase().includes(value.contains.toLowerCase());
      throw new Error(`Unhandled filter for ${key}`);
    }
    return row[key] === value;
  });
}

function projectNote(row: FixtureNote, fields?: Prisma.notesInclude | Prisma.notesSelect | null) {
  const result: Record<string, any> = { ...row, attachments: [], tags: [], _count: { comments: 0, histories: 0 } };
  for (const direction of ['references', 'referencedBy'] as const) {
    const selection = fields?.[direction];
    if (!selection) continue;
    const foreignKey = direction === 'references' ? 'fromNoteId' : 'toNoteId';
    const related = edges.filter(edge => edge[foreignKey] === row.id && matches(edge, selection === true ? {} : selection.where));
    result[direction] = related.map(edge => {
      if (selection === true || !selection.select) return edge;
      const other = direction === 'references' ? 'toNote' : 'fromNote';
      const id = edge[`${other}Id`];
      const { content, createdAt, updatedAt, shareEncryptedUrl } = notesById.get(id)!;
      const noteSelection = selection.select[other];
      return {
        [`${other}Id`]: id,
        [other]: {
          content, createdAt, updatedAt,
          ...(noteSelection && noteSelection !== true && noteSelection.select?.shareEncryptedUrl && { shareEncryptedUrl }),
        },
      };
    });
  }
  return result;
}

const findMany = async ({ where, select, include }: Prisma.notesFindManyArgs) =>
  [...notesById.values()].filter(row => matches(row, where)).map(row => projectNote(row, select ?? include));
const findFirst = async (args: Prisma.notesFindManyArgs) => (await findMany(args))[0] ?? null;
const sendWebhook = mock((_data: unknown) => {});
const createComment = mock(async ({ data }: Prisma.commentsCreateArgs) => ({ ...data, id: 1 }));
const createReference = mock(async ({ data }: { data: { fromNoteId: number; toNoteId: number } }) => {
  expect(inTransaction).toBe(true);
  const result = { ...data, id: edges.length + 1, createdAt: date };
  edges.push(result);
  return result;
});

const db = {
  notes: { findMany, findFirst, findUnique: findFirst, deleteMany: async () => ({ count: 1 }) },
  noteReference: {
    findMany: async ({ where, include, orderBy }: Prisma.noteReferenceFindManyArgs) => {
      expect(orderBy).toEqual({ createdAt: 'desc' });
      return edges.filter(edge => matches(edge, where)).reverse().map(edge => ({
        ...edge,
        ...(include?.fromNote && { fromNote: projectNote(notesById.get(edge.fromNoteId)!) }),
        ...(include?.toNote && { toNote: projectNote(notesById.get(edge.toNoteId)!) }),
      }));
    },
    create: createReference,
    deleteMany: async ({ where }: { where: Prisma.noteReferenceWhereInput }) => {
      edges = edges.filter(edge => !matches(edge, where));
    },
  },
  comments: { create: createComment, deleteMany: async () => ({ count: 0 }) },
  noteHistory: { deleteMany: async () => ({ count: 0 }) },
  tagsToNote: { findMany: async () => [], deleteMany: async () => ({ count: 0 }) },
  $queryRaw: async (sql: TemplateStringsArray, ids: Prisma.Sql, accountId: number) => {
    expect(inTransaction).toBe(true);
    expect(sql.join('')).toContain('FOR SHARE');
    expect(sql.join('')).toContain('"accountId" =');
    expect(sql.join('')).toContain('"isRecycle" = false');
    return [...notesById.values()].filter(row => ids.values.includes(row.id) && row.accountId === accountId && !row.isRecycle);
  },
  $transaction: async (run: (tx: any) => Promise<unknown>) => {
    inTransaction = true;
    try { return await run(db); }
    finally { inTransaction = false; }
  },
};

const vectorQuery = mock(async () => [20, 14, 12, 22, 13].map(id => ({
  score: 0.9,
  metadata: { id, text: `stale index text ${id}` },
})));
const embeddingModel: EmbeddingModelV1<string> = {
  specificationVersion: 'v1', provider: 'fixture', modelId: 'fixture',
  maxEmbeddingsPerCall: 1, supportsParallelCalls: true,
  doEmbed: async ({ values }) => ({ embeddings: values.map(() => [1]) }),
};
const modelStream = mock(async (_instructions: string | undefined, _accountId: unknown) => ({
  fullStream: (async function* () { yield { type: 'text-delta', textDelta: 'fixture response' }; })(),
}));
const commentGenerate = mock(async (_messages: { role: string; content: string }[]) => ({ text: 'fixture comment' }));

mock.module('../../prisma', () => ({ prisma: db }));
mock.module('../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({ embeddingTopK: 10 }) }));
mock.module('../../routerTrpc/_app', () => ({ userCaller: (ctx: any) => ({ notes: noteRouter.createCaller(ctx) }) }));
mock.module('../../lib/files', () => ({ FileService: {} }));
mock.module('../../lib/helper', () => ({ SendWebhook: sendWebhook, getAllPathTags: () => [], verifyToken: async () => null }));
mock.module('../../jobs/rebuildEmbeddingJob', () => ({ RebuildEmbeddingJob: {} }));
mock.module('../../routerTrpc/notification', () => ({ CreateNotification: () => {} }));

const { AiModelFactory } = await import('../../aiServer/aiModelFactory');
spyOn(AiModelFactory, 'GetProvider').mockResolvedValue({
  Embeddings: embeddingModel,
  VectorStore: { query: vectorQuery },
} as unknown as Awaited<ReturnType<typeof AiModelFactory.GetProvider>>);
spyOn(AiModelFactory, 'BaseChatAgent').mockImplementation(async ({ extraInstructions }) => ({
  stream: async (_messages: unknown, { runtimeContext }: { runtimeContext: RuntimeContext }) =>
    modelStream(extraInstructions, runtimeContext.get('accountId')),
}) as unknown as Awaited<ReturnType<typeof AiModelFactory.BaseChatAgent>>);
spyOn(AiModelFactory, 'RelatedNotesAgent').mockResolvedValue({
  generate: async () => ({ text: 'example keyword' }),
} as unknown as Awaited<ReturnType<typeof AiModelFactory.RelatedNotesAgent>>);
const commentAgent = spyOn(AiModelFactory, 'CommentAgent').mockResolvedValue({
  generate: commentGenerate,
} as unknown as Awaited<ReturnType<typeof AiModelFactory.CommentAgent>>);
spyOn(AiModelFactory, 'queryAndDeleteVectorById').mockResolvedValue({ success: true, deletedData: [] });

const { noteRouter } = await import('../../routerTrpc/note');
const { aiRouter } = await import('../../routerTrpc/ai');
const { AiService } = await import('../../aiServer');
const { searchBlinkoTool } = await import('../../aiServer/tools/searchBlinko');
const session = (accountId: number) => ({ id: String(accountId), sub: String(accountId), name: 'fixture user', role: 'user', exp: 0, iat: 0 });
const caller = (accountId: number) => noteRouter.createCaller(session(accountId));
const anonymous = noteRouter.createCaller({} as any);

type NoteWithReferences = NonNullable<Awaited<ReturnType<ReturnType<typeof caller>['detail']>>>;
type ReferenceLists = Pick<NoteWithReferences, 'references' | 'referencedBy'>;
function expectReadableReferences(result: ReferenceLists | undefined | null, to: number[], from: number[]) {
  expect(result?.references?.map(edge => [edge.toNoteId, edge.toNote?.content])).toEqual(to.map(id => [id, `note ${id}`]));
  expect(result?.referencedBy?.map(edge => [edge.fromNoteId, edge.fromNote?.content])).toEqual(from.map(id => [id, `note ${id}`]));
}

test('list and detail expose only owned and internally shared endpoints to a shared note reader', async () => {
  const list = await caller(1).list({});
  expect(list.map(note => note.id)).not.toContain(11);
  expectReadableReferences(list.find(row => row.id === 10), [12, 13], [21, 22]);
  expectReadableReferences(await caller(1).detail({ id: 10 }), [12, 13], [21, 22]);
  notesById.get(12)!.internalShares = [];
  expectReadableReferences(await caller(1).detail({ id: 10 }), [13], [21, 22]);
});

test('listByIds keeps its owner filter and also filters both reference directions', async () => {
  const results = await caller(1).listByIds({ ids: [10, 13] });
  expect(results.map(note => note.id)).toEqual([13]);
  expectReadableReferences(results[0], [12], [10, 22]);
});

test('AI search and related notes use the vector result with authorized references', async () => {
  const results = await caller(1).list({ isUseAiQuery: true, searchText: 'query' });
  const related = await caller(1).relatedNotes({ id: 13 });
  for (const rows of [results, related]) {
    expect(rows.map(note => note.id)).toEqual([13, 22]);
    expectReadableReferences(rows[0], [12], [10, 22]);
  }
});

test('RAG streams authorized citations while giving the model only live result text', async () => {
  const stream = await aiRouter.createCaller(session(1)).completions({
    question: 'fixture question', conversations: [], withRAG: true,
  });
  const first = await stream.next();
  const notes = first.value?.notes;
  expect(notes?.map(row => row.id)).toEqual([13, 22]);
  expectReadableReferences(notes?.[0], [12], [10, 22]);
  expect(modelStream).toHaveBeenCalledWith('Current user name: fixture user\n\nThis is the note content:\nnote 13\nnote 22', 1);
  expect((await stream.next()).value).toEqual({ chunk: { type: 'text-delta', textDelta: 'fixture response' } });
  expect((await stream.next()).done).toBe(true);
});

test('explicit chat sources require current access and never change the stored question', async () => {
  const caller = aiRouter.createCaller(session(1));
  const request = { question: 'What connects these?', sourceIds: [12, 13], conversations: [], withRAG: false };
  const stream = await caller.completions(request);
  expect((await stream.next()).value).toEqual({ notes: [] });
  await stream.return(undefined);
  expect(request.question).toBe('What connects these?');
  expect(modelStream).toHaveBeenCalledTimes(1);
  notesById.get(12)!.internalShares = [];
  for (const sourceIds of [[12], [13, 11], [14], [12345]]) {
    const failed = await caller.completions({ ...request, sourceIds });
    await expect(failed.next()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  }
  expect(modelStream).toHaveBeenCalledTimes(1);
});

test('scoped chat cannot read explicit sources or enable private retrieval and tools', async () => {
  const { router } = await import('../../middleware');
  const allowed = router({ ai: aiRouter }).createCaller({ ...session(1), permissions: ['ai.completions'] });
  const input = { question: 'plain chat', conversations: [], withRAG: true, withTools: true, withOnline: true };
  const forbidden = await allowed.ai.completions({ ...input, sourceIds: [13] });
  await expect(forbidden.next()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  const stream = await allowed.ai.completions(input);
  expect((await stream.next()).value).toEqual({ notes: [] });
  await stream.return(undefined);
  expect(vectorQuery).not.toHaveBeenCalled();
  expect(AiModelFactory.BaseChatAgent).toHaveBeenLastCalledWith({
    extraInstructions: '', withTools: false, withOnlineSearch: false,
  });
});

test('the model search tool excludes both unauthorized references and revoked shares', async () => {
  notesById.get(12)!.internalShares = [];
  const runtimeContext = new RuntimeContext();
  runtimeContext.set('accountId', 1);
  const result = await searchBlinkoTool.execute!({
    context: { searchText: 'query', isUseAiQuery: true }, runtimeContext,
  }) as { success: boolean; notes: NoteWithReferences[] };
  expect(result.success).toBe(true);
  expect(result.notes.map(row => row.id)).toEqual([13, 22]);
  expectReadableReferences(result.notes[0], [], [10, 22]);
  expect(JSON.stringify(result)).not.toContain('stale index text');
});

test('disabled RAG and invalid vector accounts perform no retrieval', async () => {
  const stream = await aiRouter.createCaller(session(1)).completions({
    question: 'fixture question', conversations: [], withRAG: false,
  });
  expect((await stream.next()).value).toEqual({ notes: [] });
  await stream.return(undefined);
  expect(modelStream).toHaveBeenCalledWith('Current user name: fixture user', 1);
  expect(await AiModelFactory.queryVector('query', NaN)).toEqual({ notes: [] });
  expect(vectorQuery).not.toHaveBeenCalled();
});

test('organizing an explicit selection omits account identity and extra retrieval', async () => {
  const stream = await aiRouter.createCaller(session(1)).completions({
    question: 'selected note', systemPrompt: 'selected sources only', conversations: [],
    withRAG: false, withOnline: false, withTools: false, includeUserName: false,
  });
  expect((await stream.next()).value).toEqual({ notes: [] });
  await stream.return(undefined);
  expect(modelStream).toHaveBeenCalledWith('selected sources only', 1);
  expect(vectorQuery).not.toHaveBeenCalled();
});

test('public detail includes working paths only for independently public sources and never backlinks', async () => {
  const input = { shareEncryptedUrl: 'shared-result' };
  expect(await anonymous.publicDetail(input)).toMatchObject({ hasPassword: true, data: null });
  for (const reader of [anonymous, caller(2)]) {
    const result = await reader.publicDetail({ ...input, password });
    expect(result.data?.references).toEqual([
      { toNoteId: 15, publicPath: '/share/public-source', toNote: { content: 'note 15', createdAt: date, updatedAt: date } },
      { toNoteId: 24, publicPath: '/share/future%20source', toNote: { content: 'note 24', createdAt: date, updatedAt: date } },
    ]);
    expect(result.data?.referencedBy).toBeUndefined();
    for (const reference of result.data?.references ?? []) {
      const shareEncryptedUrl = decodeURIComponent(reference.publicPath.slice('/share/'.length));
      expect((await anonymous.publicDetail({ shareEncryptedUrl })).data?.id).toBe(reference.toNoteId);
    }
  }
});

test('a note moved to the trash disappears immediately from the public list, detail and citations', async () => {
  expect((await anonymous.publicList({})).map(row => row.id)).toEqual([15, 19, 23, 24]);
  expect((await anonymous.publicList({ searchText: 'NOTE 15' })).map(row => row.id)).toEqual([15]);
  notesById.get(15)!.isRecycle = true;
  expect((await anonymous.publicList({})).map(row => row.id)).toEqual([19, 23, 24]);
  expect(await anonymous.publicList({ searchText: 'NOTE 15' })).toEqual([]);
  expect((await anonymous.publicDetail({ shareEncryptedUrl: 'public-source' })).data).toBeNull();
  const result = await anonymous.publicDetail({ shareEncryptedUrl: 'shared-result', password });
  expect(result.data?.references?.map(edge => edge.toNoteId)).toEqual([24]);
});

test('AI comment cannot load a model for a note the caller cannot read or comment on', async () => {
  const reader = session(1);
  const content = 'fixture question';
  await expect(aiRouter.createCaller(reader).AIComment({ noteId: 11, content })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(AiService.AIComment({ noteId: 14, content }, reader)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  for (const noteId of [11, 16, 17, 18]) {
    await expect(AiService.AIComment({ noteId, content })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  }
  notesById.get(12)!.internalShares = [];
  await expect(AiService.AIComment({ noteId: 12, content }, reader)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(commentAgent).not.toHaveBeenCalled();
  expect(createComment).not.toHaveBeenCalled();
});

test('AI comment accepts an owner, a read-only recipient and a public reader', async () => {
  const reader = session(1);
  const content = 'fixture question';
  await aiRouter.createCaller(reader).AIComment({ noteId: 13, content });
  await AiService.AIComment({ noteId: 12, content }, reader);
  await AiService.AIComment({ noteId: 15, content });
  expect(commentGenerate.mock.calls.map(([messages]) => messages[1].content)).toEqual(
    [13, 12, 15].map(id => `This is the note content: note ${id}`),
  );
  expect(createComment).toHaveBeenCalledTimes(3);
});

test('noteReferenceList verifies both endpoint permissions in both directions and keeps newest first', async () => {
  const reader = caller(1);
  const forward = await reader.noteReferenceList({ noteId: 10, type: 'references' });
  const back = await reader.noteReferenceList({ noteId: 10, type: 'referencedBy' });
  expect(forward.map(row => row.id)).toEqual([13, 12]);
  expect(back.map(row => row.id)).toEqual([22, 21]);
  expect(forward[0].referenceCreatedAt > forward[1].referenceCreatedAt).toBe(true);
  expect(await reader.noteReferenceList({ noteId: 20, type: 'references' })).toEqual([]);
  expect(await reader.noteReferenceList({ noteId: 11, type: 'referencedBy' })).toEqual([]);
});

test.each([[10, 13], [13, 12], [14, 13], [13, 14], [13, 404]])(
  'addReference rejects an unavailable or non-owned endpoint (%i -> %i)',
  async (fromNoteId, toNoteId) => {
    await expect(caller(1).addReference({ fromNoteId, toNoteId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(createReference).not.toHaveBeenCalled();
  },
);

test('addReference allows two active owned notes', async () => {
  expect(await caller(1).addReference({ fromNoteId: 13, toNoteId: 22 })).toMatchObject({ fromNoteId: 13, toNoteId: 22 });
  expect(createReference).toHaveBeenCalledTimes(1);
});

test('permanent deletion filters the webhook relationships and still removes hidden edges', async () => {
  expect(await caller(1).deleteMany({ ids: [13] })).toEqual({ ok: true });
  expect(sendWebhook.mock.calls[0][0]).toMatchObject({
    references: [expect.objectContaining({ toNoteId: 12 })],
    referencedBy: [expect.objectContaining({ fromNoteId: 10 }), expect.objectContaining({ fromNoteId: 22 })],
  });
  expect(edges.some(edge => edge.fromNoteId === 13 || edge.toNoteId === 13)).toBe(false);
});
