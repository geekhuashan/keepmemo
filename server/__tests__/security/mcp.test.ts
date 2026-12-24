import { afterAll, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ErrorCode, LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import express from "express";
import { createHash } from "node:crypto";

let existing: any;
const now = new Date();
const saved = mock(async ({ data }: any) => ({ ...existing, ...data }));
const transports: any[] = [];
const transcriptRows = [
  { id: 41, attachmentId: 10, rawText: "unedited recording", editedText: "修改版" },
  ...[42, 43, 44, 45, 46].map((id) => ({ id, attachmentId: null, rawText: `raw ${id}`, editedText: "" })),
];
const fixtures = [
  { id: 1, day: 3, content: `Beta 100%_\n${"续".repeat(300)}` },
  { id: 2, day: 2, content: "Beta shared", accountId: 2, sharedWith: 1 },
  { id: 3, day: 5, content: "Beta other account", accountId: 2, isShare: true },
  { id: 4, day: 4, content: "Beta archived", isArchived: true },
  { id: 5, day: 6, content: "Beta recycled", isRecycle: true },
  { id: 6, day: 1, content: "😀甲", transcriptions: transcriptRows },
  { id: 7, day: 3, content: "Other tag", tagId: 20 },
].map(({ day, tagId = 17, ...note }) => ({
  accountId: 1,
  sharedWith: null,
  isShare: false,
  isRecycle: false,
  isArchived: false,
  transcriptions: [],
  ...note,
  tags: [{ tag: { id: tagId, name: tagId === 17 ? "实验" : "Work%_" } }],
  createdAt: new Date(Date.UTC(2026, 11, day)),
  updatedAt: new Date(Date.UTC(2026, 11, day, 12)),
}));

const findNotes = mock(async ({ where, orderBy, take, select }: any) => {
  const literal = (value: string | undefined) => value?.replace(/\\([\\%_])/g, "$1").toLowerCase();
  const keyword = literal(where.content?.contains);
  const tagFilter = where.tags?.some.tag;
  const notes = fixtures.filter((note) => (
    (where.accountId === undefined || where.accountId === note.accountId) &&
    (!where.OR || where.OR.some((branch: any) => (
      branch.accountId === note.accountId || branch.internalShares?.some.accountId === note.sharedWith
    ))) &&
    (!where.id || where.id.in.includes(note.id)) &&
    (where.isRecycle === undefined || where.isRecycle === note.isRecycle) &&
    (where.isArchived === undefined || where.isArchived === note.isArchived) &&
    (!keyword || note.content.toLowerCase().includes(keyword)) &&
    (!where.createdAt?.gte || note.createdAt >= where.createdAt.gte) &&
    (!where.createdAt?.lt || note.createdAt < where.createdAt.lt) &&
    (!tagFilter || note.tags.some(({ tag }) => tag.id === tagFilter.id || tag.name.toLowerCase() === literal(tagFilter.name?.equals)))
  ));
  if (orderBy) notes.sort((left, right) => +right.createdAt - +left.createdAt || right.id - left.id);
  return notes.slice(0, take ?? notes.length).map(({ transcriptions, ...note }) => ({
    ...note,
    ...(select.transcriptions && { transcriptions: transcriptions.slice(0, select.transcriptions.take) }),
  }));
});
const connectionToken = `km_${"a".repeat(64)}`;
const taskOnlyConnectionToken = `km_${"b".repeat(64)}`;
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const connectionFixtures = [
  { id: 11, taskOnly: false, tokenHash: tokenHash(connectionToken) },
  { id: 12, taskOnly: true, tokenHash: tokenHash(taskOnlyConnectionToken) },
].map((connection) => ({ ...connection, accountId: 1, name: "Reviewer", createdAt: now, lastUsedAt: null as Date | null }));
type Connection = typeof connectionFixtures[number];
let connections = [...connectionFixtures];
let revokedConnectionId: number | undefined;

type Selection<T> = Partial<Record<keyof T, boolean>>;
function selectFields<T extends object>(row: T, select: Selection<T>) {
  return Object.fromEntries((Object.keys(select) as (keyof T)[]).filter((key) => select[key]).map((key) => [key, row[key]]));
}
const findConnection = mock(async ({ where, select }: { where: { tokenHash: string }; select: Selection<Connection> }) => {
  const connection = connections.find((row) => row.tokenHash === where.tokenHash && row.id !== revokedConnectionId);
  return connection ? selectFields(connection, select) : null;
});
const createConnection = mock(async ({ data, select }: {
  data: Omit<Connection, "id" | "createdAt" | "lastUsedAt">; select: Selection<Connection>;
}) => {
  const connection = { ...data, id: 20 + connections.length, createdAt: now, lastUsedAt: null };
  connections.push(connection);
  return selectFields(connection, select);
});
const listConnections = mock(async ({ where, select }: { where: { accountId: number }; select: Selection<Connection> }) =>
  connections.filter((row) => row.accountId === where.accountId).sort((a, b) => b.id - a.id).map((row) => selectFields(row, select)),
);
const markConnectionUsed = mock(async ({ where, data }: {
  where: { id: number; OR: Array<{ lastUsedAt: null | { lte: Date } }> }; data: { lastUsedAt: Date };
}) => {
  const row = connections.find((item) => item.id === where.id && item.id !== revokedConnectionId);
  if (!row || !where.OR.some(({ lastUsedAt }) => lastUsedAt === null
    ? row.lastUsedAt === null
    : row.lastUsedAt !== null && row.lastUsedAt <= lastUsedAt.lte)) return { count: 0 };
  row.lastUsedAt = data.lastUsedAt;
  return { count: 1 };
});
const taskFields = { id: 71, instruction: "Organize the selected notes", type: "todo", sourceIds: [1, 4], includeTranscripts: true };
const limitedTask = { ...taskFields, id: 101, sourceIds: [6, 4], includeTranscripts: false };
const transcriptTask = { ...taskFields, id: 102, sourceIds: [6, 2, 3, 5] };
const followUpTask = { ...taskFields, id: 105, instruction: "Refine the previous result", sourceIds: [6, 1] };
const taskFixtures = [
  { ...taskFields, accountId: 1, connectionId: 11, closedAt: null },
  { ...taskFields, id: 72, accountId: 1, connectionId: 11, closedAt: now },
  ...Array.from({ length: 11 }, (_, i) => ({ ...taskFields, id: 80 + i, accountId: 1, connectionId: 12, closedAt: null })),
  { ...limitedTask, accountId: 1, connectionId: 12, closedAt: null as Date | null },
  { ...transcriptTask, accountId: 1, connectionId: 12, closedAt: null },
  { ...taskFields, id: 103, accountId: 1, connectionId: 12, closedAt: now },
  { ...taskFields, id: 104, accountId: 2, connectionId: 12, closedAt: null },
  { ...followUpTask, accountId: 1, connectionId: 12, closedAt: null },
].map((task) => ({
  ...task,
  firstReadAt: null as Date | null,
  previousDraftId: task.id === followUpTask.id ? 201 : null,
}));
let tasks = [...taskFixtures];
const findTasks = mock(async ({ where, select, take }: {
  where: { id?: number; accountId: number; connectionId: number; closedAt: Date | null };
  select: Selection<typeof taskFixtures[number]>;
  take: number;
}) => tasks.filter((task) => (
  task.accountId === where.accountId && task.connectionId === where.connectionId && task.closedAt === where.closedAt
  && (where.id === undefined || where.id === task.id)
)).slice(0, take).map((task) => selectFields(task, select)));

const firstRead = mock(async ({ where, data }: {
  where: { id: number; firstReadAt: null }; data: { firstReadAt: Date };
}) => {
  const task = tasks.find((row) => row.id === where.id && row.firstReadAt === where.firstReadAt);
  if (!task) return { count: 0 };
  task.firstReadAt = data.firstReadAt;
  return { count: 1 };
});
const previousTask = { instruction: "旧问🧪".repeat(20), accountId: 1, connectionId: 12, closedAt: now, previousDraftId: 200 };
const previousDraft = { id: 201, content: "旧答🙂".repeat(20), accountId: 1, originId: 12, task: previousTask };
const drafts = [
  previousDraft,
  { ...previousDraft, id: 202, accountId: 2 },
  { ...previousDraft, id: 203, originId: 11 },
  { ...previousDraft, id: 204, task: { ...previousTask, connectionId: 11 } },
  { ...previousDraft, id: 205, task: { ...previousTask, accountId: 2 } },
  { ...previousDraft, id: 206, task: null },
  { ...previousDraft, id: 207, task: { ...previousTask, closedAt: null } },
];
const findPreviousDraft = mock(async ({ where, select }: {
  where: {
    id: number; accountId: number; originId: number;
    task: { is: { accountId: number; connectionId: number; closedAt: { not: null } } };
  };
  select: { content: true; task: { select: { instruction: true } } };
}) => {
  const taskScope = where.task.is;
  const draft = drafts.find((row) => (
    row.id === where.id && row.accountId === where.accountId && row.originId === where.originId &&
    row.task?.accountId === taskScope.accountId && row.task?.connectionId === taskScope.connectionId &&
    row.task?.closedAt !== taskScope.closedAt.not
  ));
  if (!draft?.task) return null;
  expect(select).toEqual({ content: true, task: { select: { instruction: true } } });
  return { content: draft.content, task: { instruction: draft.task.instruction } };
});
const lockQuery = mock(async (sql: TemplateStringsArray, ...params: number[]) => {
  const query = sql.join("?");
  if (query.includes('FROM "agentConnection"')) {
    expect(query).toContain('WHERE "id" = ? AND "accountId" = ?');
    expect(query).toContain("FOR KEY SHARE");
    const [id, accountId] = params;
    return connections.filter((row) => row.id === id && row.accountId === accountId && row.id !== revokedConnectionId);
  }

  expect(query).toContain('WHERE "id" = ? AND "accountId" = ? AND "connectionId" = ?');
  const [id, accountId, connectionId] = params;
  const reply = query.includes("FOR UPDATE");
  if (!reply) {
    expect(query).toContain('AND "closedAt" IS NULL');
    expect(query).toContain("FOR NO KEY UPDATE");
    expect(query).toContain('"firstReadAt", "previousDraftId"');
  }
  return tasks.filter((row) => (
    row.id === id && row.accountId === accountId && row.connectionId === connectionId && (reply || row.closedAt === null)
  ));
});
const taskTx = {
  notes: { findMany: findNotes },
  agentTask: { updateMany: firstRead },
  agentDraft: { findFirst: findPreviousDraft },
  $queryRaw: lockQuery,
};
const taskTransaction = mock(async (run: (tx: typeof taskTx) => unknown) => run(taskTx));

mock.module("../../prisma", () => ({
  prisma: {
    $transaction: taskTransaction,
    notes: { findMany: findNotes },
    agentConnection: { findUnique: findConnection, create: createConnection, findMany: listConnections, updateMany: markConnectionUsed },
    agentTask: { findMany: findTasks },
    mcpServers: {
      findUnique: async () => existing,
      create: saved,
      update: saved,
    },
  },
}));
mock.module("@modelcontextprotocol/sdk/client/stdio.js", () => ({
  StdioClientTransport: class {
    constructor(config: any) {
      transports.push(config);
    }
  },
}));
const { mcpClientManager } = await import(
  "../../aiServer/mcp/McpClientManager"
);
mcpClientManager.stopCleanup();
mock.module("../../aiServer/mcp", () => ({ mcpClientManager }));
const { mcpServersRouter } = await import("../../routerTrpc/mcpServers");
const admin = mcpServersRouter.createCaller({
  id: "1",
  sub: "1",
  name: "admin",
  role: "superadmin",
} as any);
const previousAllowlist = process.env.BLINKO_MCP_STDIO_ALLOWLIST;
beforeEach(() => {
  delete process.env.BLINKO_MCP_STDIO_ALLOWLIST;
  transports.length = 0;
  saved.mockClear();
  connections = connectionFixtures.map((row) => ({ ...row }));
  existing = {
    id: 1,
    name: "test",
    type: "stdio",
    command: "node",
    args: ["approved-server.js"],
    env: {},
    isEnabled: true,
    description: null,
    url: null,
    headers: null,
    createdAt: now,
    updatedAt: now,
  };
});
afterAll(() => {
  if (previousAllowlist === undefined)
    delete process.env.BLINKO_MCP_STDIO_ALLOWLIST;
  else process.env.BLINKO_MCP_STDIO_ALLOWLIST = previousAllowlist;
});
test("web administrators cannot create or enable a stdio command without operator approval", async () => {
  await expect(
    admin.create({
      name: "test",
      type: "stdio",
      command: "node",
      args: ["-e", "console.log(1)"],
    }),
  ).rejects.toThrow("approved");
  await expect(admin.update({ id: 1, isEnabled: true })).rejects.toThrow(
    "approved",
  );
  expect(saved).not.toHaveBeenCalled();
});
test("partial updates validate the merged command, arguments and environment", async () => {
  process.env.BLINKO_MCP_STDIO_ALLOWLIST = JSON.stringify([
    { command: "node", args: existing.args, env: {} },
  ]);
  await expect(
    admin.update({ id: 1, args: ["-e", "console.log(1)"] }),
  ).rejects.toThrow("approved");
  await expect(
    admin.update({ id: 1, env: { NODE_OPTIONS: "--require=other.js" } }),
  ).rejects.toThrow("approved");
  expect(saved).not.toHaveBeenCalled();
  expect(
    (await admin.update({ id: 1, description: "Allowed metadata change" }))
      .description,
  ).toBe("Allowed metadata change");
});
test("runtime blocks pre-existing unapproved database configurations before constructing a transport", async () => {
  await expect(mcpClientManager.connect(1)).rejects.toThrow("approved");
  expect(transports.length).toBe(0);
});
test("runtime uses the same operator-approved tuple and omits application secrets", () => {
  process.env.BLINKO_MCP_STDIO_ALLOWLIST = JSON.stringify([
    { command: "node", args: existing.args, env: {} },
  ]);
  // Exercise the production transport factory without starting a child process.
  (mcpClientManager as any).createStdioTransport(existing);
  expect(transports[0].args).toEqual(["approved-server.js"]);
  expect(transports[0].env).not.toHaveProperty("DATABASE_URL");
  expect(transports[0].env).not.toHaveProperty("NEXTAUTH_SECRET");
});

const legacyUpsert = mock(async () => ({ id: 50 }));
const legacyTrash = mock(async () => ({}));
mock.module("../../routerTrpc/_app", () => ({
  userCaller: ({ id }: { id: string }) => {
    const accountId = Number(id);
    const accessibleNotes = fixtures.filter((note) => note.accountId === accountId || note.sharedWith === accountId);
    return { notes: {
      detail: async ({ id: noteId }: { id: number }) => accessibleNotes.find((note) => note.id === noteId) ?? null,
      list: async () => accessibleNotes.filter((note) => !note.isRecycle && !note.isArchived),
      upsert: legacyUpsert,
      trashMany: legacyTrash,
    } };
  },
}));
mock.module("../../routerTrpc/config", () => ({ getGlobalConfig: async () => ({}) }));
mock.module("../../jobs/aiScheduledTaskJob", () => ({ AIScheduledTaskJob: {} }));
const { proposeNoteTool } = await import("../../aiServer/tools/proposeNote");
// Use the production schema and substitute draft persistence for router tests.
const executeProposal = proposeNoteTool.execute;
const propose = spyOn(proposeNoteTool, "execute").mockImplementation(async () => ({ success: true, draftId: 51 }));
const { generateApiToken } = await import("../../lib/helper");
const { agentConnectionRouter } = await import("../../routerTrpc/agentConnection");
const { default: mcpRouter } = await import("../../routerExpress/mcp");

describe("external KeepMemo MCP", () => {
  let httpServer: ReturnType<express.Express["listen"]>;
  let origin: string;
  let token: string;
  let sameAccountJwt: string;
  let otherToken: string;
  let restrictedToken: string;
  const previousSecret = process.env.JWT_SECRET;

  beforeAll(async () => {
    process.env.JWT_SECRET = "TEST_ONLY_KEEP_MEMO_MCP_SIGNING_KEY";
    const owner = { id: 1, name: "owner", role: "superadmin" };
    token = await generateApiToken(owner);
    sameAccountJwt = await generateApiToken({ ...owner, role: "user" });
    otherToken = await generateApiToken({ ...owner, id: 2, name: "other" });
    restrictedToken = await generateApiToken(owner, ["notes.upsert", "ai.completions", "users.list", "users.genTokenByUserId"]);
    const app = express();
    app.use(mcpRouter);
    httpServer = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      httpServer.once("listening", resolve);
      httpServer.once("error", reject);
    });
    const address = httpServer.address();
    if (!address || typeof address === "string") throw new Error("Missing test HTTP address");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    propose.mockRestore();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  beforeEach(() => {
    findNotes.mockClear();
    legacyUpsert.mockClear();
    propose.mockClear();
    findConnection.mockClear();
    findTasks.mockClear();
    createConnection.mockClear();
    markConnectionUsed.mockClear();
    firstRead.mockClear();
    findPreviousDraft.mockClear();
    lockQuery.mockClear();
    taskTransaction.mockClear();
    tasks = taskFixtures.map((row) => ({ ...row }));
    revokedConnectionId = undefined;
  });

  const headersFor = (credential: string) => ({ Authorization: `Bearer ${credential}` });
  const rpcCall = (name: string, args: Record<string, unknown>) => ({
    jsonrpc: "2.0", id: 400, method: "tools/call", params: { name, arguments: args },
  });
  const post = (url: string | URL, body: object, headers: Record<string, string> = {}) => fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });

  async function withClient(
    path: "/mcp" | "/sse",
    run: (client: Client, session: { url: string; headers: Record<string, string> }) => Promise<void>,
    credential = token,
  ) {
    const url = new URL(path, origin);
    const requestInit = { headers: headersFor(credential) };
    let sseMessageUrl: string | undefined;
    const transport = path === "/mcp"
      ? new StreamableHTTPClientTransport(url, { requestInit })
      : new SSEClientTransport(url, {
        requestInit,
        fetch: (input, init) => {
          if (init?.method === "POST") sseMessageUrl = String(input);
          return fetch(input, init);
        },
      });
    const client = new Client({ name: "keepmemo-test", version: "1.0" });
    try {
      await client.connect(transport);
      const session = transport instanceof StreamableHTTPClientTransport
        ? { url: url.href, headers: { "Mcp-Session-Id": transport.sessionId!, "Mcp-Protocol-Version": LATEST_PROTOCOL_VERSION } }
        : { url: sseMessageUrl!, headers: {} };
      await run(client, session);
    } finally {
      try {
        if (transport instanceof StreamableHTTPClientTransport && transport.sessionId) await transport.terminateSession();
      } finally {
        await client.close();
      }
    }
  }

  test("signed-in users create and list the saved connection scope", async () => {
    const login = { id: "1", sub: "1", name: "owner", role: "user", iat: 0, exp: 0, twoFactorVerified: false };
    const owner = agentConnectionRouter.createCaller(login);
    const allRecords = await owner.create({ name: "All notes", taskOnly: false });
    const taskOnly = await owner.create({ name: "Assigned only" });
    expect(allRecords.taskOnly).toBe(false);
    expect(taskOnly.taskOnly).toBe(true);
    expect(taskOnly.token).toMatch(/^km_[0-9a-f]{64}$/);
    expect(createConnection.mock.lastCall?.[0].data).toEqual({
      accountId: 1, name: "Assigned only", taskOnly: true, tokenHash: tokenHash(taskOnly.token),
    });
    for (const created of [allRecords, taskOnly]) {
      expect(created.lastUsedAt).toBeNull();
      expect(created).not.toHaveProperty("tokenHash");
    }
    expect(await owner.list()).toMatchObject([
      { id: taskOnly.id, taskOnly: true }, { id: allRecords.id, taskOnly: false },
      { id: 12, taskOnly: true }, { id: 11, taskOnly: false },
    ]);
    for (const item of await owner.list()) {
      expect(item.lastUsedAt).toBeNull();
      expect(item).not.toHaveProperty("token");
      expect(item).not.toHaveProperty("tokenHash");
    }
    const ownContext = await owner.context({ noteIds: [1, 2], includeTranscripts: false });
    expect(ownContext.notes.map((note) => note.source.noteId)).toEqual([1]);
    expect(ownContext.unavailableIds).toEqual([2]);
    const other = agentConnectionRouter.createCaller({ ...login, id: "2", sub: "2" });
    expect(await other.list()).toEqual([]);
    const apiCaller = agentConnectionRouter.createCaller({ ...login, twoFactorVerified: undefined });
    await expect(apiCaller.create({ name: "Blocked", taskOnly: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const restricted = agentConnectionRouter.createCaller({ ...login, permissions: ["list", "create", "search", "context", "revoke"] });
    await expect(restricted.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(restricted.create({ name: "Restricted" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(restricted.search({ query: "test" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(restricted.context({ noteIds: [1], includeTranscripts: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(restricted.revoke({ id: 11 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(createConnection).toHaveBeenCalledTimes(2);
  });

  test("MCP authentication records connection use at most once a minute", async () => {
    const owner = agentConnectionRouter.createCaller({ id: "1", sub: "1", name: "owner", role: "user", iat: 0, exp: 0, twoFactorVerified: false });
    await withClient("/mcp", async (client, session) => {
      const connection = connections.find(({ id }) => id === 11)!;
      const firstUse = connection.lastUsedAt!;
      expect(firstUse).toBeInstanceOf(Date);
      expect(await owner.list()).toContainEqual(expect.objectContaining({ id: 11, lastUsedAt: firstUse }));
      expect(markConnectionUsed).toHaveBeenCalledTimes(1);
      expect(markConnectionUsed.mock.lastCall?.[0]).toEqual({
        where: { id: 11, OR: [{ lastUsedAt: null }, { lastUsedAt: { lte: new Date(+firstUse - 60_000) } }] },
        data: { lastUsedAt: firstUse },
      });
      await client.listTools();
      expect(connection.lastUsedAt).toBe(firstUse);
      expect(markConnectionUsed).toHaveBeenCalledTimes(1);

      const stale = new Date(+firstUse - 61_000);
      connection.lastUsedAt = stale;
      const invalid = await post(session.url, rpcCall("listTasks", {}), {
        ...session.headers, ...headersFor(`km_${"c".repeat(64)}`),
      });
      expect(invalid.status).toBe(401);
      expect(connection.lastUsedAt).toBe(stale);
      expect(markConnectionUsed).toHaveBeenCalledTimes(1);
      await client.listTools();
      expect(+connection.lastUsedAt!).toBeGreaterThan(+stale);
      expect(markConnectionUsed).toHaveBeenCalledTimes(2);
      expect(connections.find(({ id }) => id === 12)?.lastUsedAt).toBeNull();
    }, connectionToken);
  });

  for (const path of ["/mcp", "/sse"] as const) {
    test(`${path} exposes the actual schemas, compatibility names and reading workflow`, async () => {
      await withClient(path, async (client) => {
        const { tools } = await client.listTools();
        expect(tools.map(({ name }) => name).sort()).toEqual([
          "appendToNote", "createComment", "createScheduledTask", "deleteBlinko", "deleteScheduledTask",
          "getNote", "getNoteContext", "getTranscript", "listScheduledTasks", "proposeNote", "searchBlinko",
          "searchNotes", "updateBlinko", "upsertBlinko", "webExtra", "webSearch",
        ].sort());
        for (const tool of tools) expect(tool.inputSchema.properties ?? {}).not.toHaveProperty("token");
        const search = tools.find(({ name }) => name === "searchNotes")!;
        expect(search.description).toContain("getNoteContext");
        expect(search.annotations?.readOnlyHint).toBe(true);
        expect(search.inputSchema.properties).toMatchObject({
          query: { type: "string", maxLength: 256 },
          tag: {}, startDate: {}, endDate: {},
          limit: { type: "integer", minimum: 1, maximum: 30, default: 10 },
        });
        const read = tools.find(({ name }) => name === "getNoteContext")!;
        expect(read.inputSchema).toMatchObject({
          required: ["noteIds"],
          properties: {
            noteIds: { type: "array", minItems: 1, maxItems: 20, items: { type: "integer", minimum: 1 } },
            limit: { type: "integer", minimum: 1, maximum: 20, default: 5 },
            maxChars: { type: "integer", minimum: 1, maximum: 20_000, default: 6_000 },
            includeTranscripts: { type: "boolean", default: false },
          },
        });

        const result = await client.callTool({ name: "searchNotes", arguments: {} });
        expect(result.structuredContent).toMatchObject({ success: true, notes: [{ id: 7 }, { id: 1 }, { id: 6 }] });
        const context = await client.callTool({ name: "getNoteContext", arguments: { noteIds: [1, 2, 3, 5] } });
        expect(context.structuredContent).toMatchObject({
          notes: [{ source: { noteId: 1, path: "/detail?id=1" } }], unavailableIds: [2, 3, 5],
        });
        expect(findNotes.mock.lastCall?.[0].select.transcriptions).toBe(false);

        const legacyRead = await client.callTool({ name: "getNote", arguments: { id: 2 } });
        expect(legacyRead.structuredContent).toMatchObject({ success: true, note: { id: 2, content: "Beta shared" } });
        const legacySearch = await client.callTool({ name: "searchBlinko", arguments: {} });
        expect(legacySearch.structuredContent?.notes).toContainEqual(expect.objectContaining({ id: 2, content: "Beta shared" }));

        const draft = tools.find(({ name }) => name === "proposeNote")!;
        expect(draft.inputSchema.required).toEqual(["content", "requestId"]);
        expect(draft.inputSchema.properties).toMatchObject({
          sourceIds: { maxItems: 8 }, requestId: { maxLength: 128 }, taskId: { type: "integer", exclusiveMinimum: 0 },
        });
        const proposed = await client.callTool({ name: "proposeNote", arguments: { content: "draft", requestId: "test", sourceIds: [1], type: "todo" } });
        expect(proposed.structuredContent).toEqual({ success: true, draftId: 51 });
        expect(propose).toHaveBeenCalledWith({ context: { content: "draft", requestId: "test", sourceIds: [1], type: "todo" }, accountId: 1 });
        await expect(client.callTool({ name: "listTasks", arguments: {} })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
        expect(findTasks).not.toHaveBeenCalled();
        const taskRead = await client.callTool({ name: "getNoteContext", arguments: { taskId: 71, noteIds: [1] } });
        expect(taskRead).toMatchObject({ isError: true, structuredContent: { success: false } });
        expect(taskTransaction).not.toHaveBeenCalled();
        propose.mockImplementationOnce(executeProposal);
        const blocked = await client.callTool({
          name: "proposeNote", arguments: { taskId: 71, content: "draft", requestId: "blocked", connectionId: 11 },
        });
        expect(blocked).toMatchObject({ isError: true, structuredContent: { success: false, code: "FORBIDDEN" } });
        expect(legacyUpsert).not.toHaveBeenCalled();
      });
    });

    test(`${path} rejects restricted credentials and cross-account sessions before tool dispatch`, async () => {
      const initialize = {
        jsonrpc: "2.0", id: 1, method: "initialize",
        params: { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "fixture", version: "1" } },
      };
      const connect = (headers: Record<string, string>) => path === "/mcp"
        ? post(origin + path, initialize, headers)
        : fetch(origin + path, { headers });
      expect((await connect({})).status).toBe(401);
      expect((await connect(headersFor(restrictedToken))).status).toBe(403);
      await withClient(path, async (_client, session) => {
        const call = (credential: string, name: string, args: Record<string, unknown>) => post(
          session.url, rpcCall(name, args), { ...session.headers, ...headersFor(credential) },
        );
        expect((await call(otherToken, "getNoteContext", { noteIds: [1] })).status).toBe(403);
        expect((await call(restrictedToken, "searchNotes", {})).status).toBe(403);
        expect((await call(restrictedToken, "getNoteContext", { noteIds: [1] })).status).toBe(403);
        expect((await call(restrictedToken, "upsertBlinko", { content: "would immediately write" })).status).toBe(403);
        expect((await call(restrictedToken, "proposeNote", { content: "would draft", requestId: "blocked" })).status).toBe(403);
      });
      expect(findNotes).not.toHaveBeenCalled();
      expect(legacyUpsert).not.toHaveBeenCalled();
      expect(propose).not.toHaveBeenCalled();
    });

    test(`${path} scopes revocable credentials and binds each session to its connection`, async () => {
      await withClient(path, async (client, session) => {
        const { tools } = await client.listTools();
        expect(tools.map(({ name }) => name).sort()).toEqual(["getNoteContext", "listTasks", "proposeNote", "searchNotes"]);
        const queue = tools.find(({ name }) => name === "listTasks")!;
        expect(queue.annotations?.readOnlyHint).toBe(true);
        expect(queue.inputSchema.properties).toMatchObject({ limit: { minimum: 1, maximum: 30, default: 10 } });
        expect(queue.description).toContain("getNoteContext");
        expect(queue.description).toContain("proposeNote");
        const pending = await client.callTool({ name: "listTasks", arguments: { connectionId: 12, accountId: 2 } });
        expect(pending.structuredContent).toEqual({ success: true, tasks: [taskFields] });
        expect(findTasks.mock.lastCall?.[0]).toMatchObject({ where: { connectionId: 11, accountId: 1, closedAt: null }, take: 10 });
        await expect(client.callTool({ name: "listTasks", arguments: { limit: 31 } })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
        const search = await client.callTool({ name: "searchNotes", arguments: { query: "Beta" } });
        expect(search.structuredContent).toMatchObject({ notes: [{ id: 1 }], hasMore: false });
        expect(findNotes.mock.lastCall?.[0].where).toMatchObject({ accountId: 1, isRecycle: false });
        const read = await client.callTool({
          name: "getNoteContext", arguments: { noteIds: [2, 3, 5, 4], includeTranscripts: true },
        });
        expect(read.structuredContent).toMatchObject({ notes: [{ source: { noteId: 4 } }], unavailableIds: [2, 3, 5] });
        await expect(client.callTool({ name: "upsertBlinko", arguments: { content: "blocked" } })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
        const proposed = await client.callTool({ name: "proposeNote", arguments: {
          content: "draft", requestId: "scoped", taskId: 71, token: otherToken, accountId: 2,
        } });
        expect(proposed.structuredContent).toEqual({ success: true, draftId: 51 });
        expect(propose).toHaveBeenCalledWith({
          context: { content: "draft", requestId: "scoped", taskId: 71 },
          accountId: 1, origin: { id: 11, name: "Reviewer", taskOnly: false },
        });

        const call = (credential: string) => post(session.url, rpcCall("searchNotes", {}), { ...session.headers, ...headersFor(credential) });
        expect((await call(taskOnlyConnectionToken)).status).toBe(403);
        expect((await call(sameAccountJwt)).status).toBe(403);
        expect(findConnection.mock.calls.filter(([query]) => query.where.tokenHash === tokenHash(connectionToken)).length).toBeGreaterThanOrEqual(5);

        revokedConnectionId = 11;
        try {
          const url = new URL(session.url);
          url.searchParams.set("token", sameAccountJwt);
          const response = await post(url, rpcCall("searchNotes", {}), { ...session.headers, ...headersFor(connectionToken) });
          expect(response.status).toBe(401);
          const tasksResponse = await post(url, rpcCall("listTasks", {}), { ...session.headers, ...headersFor(connectionToken) });
          expect(tasksResponse.status).toBe(401);
          expect(findTasks).toHaveBeenCalledTimes(1);
          const revokedHeaders = { ...session.headers, ...headersFor(connectionToken), Accept: "text/event-stream" };
          const streamUrl = path === "/mcp" ? session.url : origin + path;
          expect((await fetch(streamUrl, { headers: revokedHeaders })).status).toBe(401);
          if (path === "/mcp") {
            expect((await fetch(streamUrl, { method: "DELETE", headers: revokedHeaders })).status).toBe(401);
          }
          expect(findNotes).toHaveBeenCalledTimes(2);
        } finally {
          revokedConnectionId = undefined;
        }
      }, connectionToken);
      await withClient(path, async (_client, session) => {
        const response = await post(session.url, rpcCall("searchNotes", {}), { ...session.headers, ...headersFor(connectionToken) });
        expect(response.status).toBe(403);
      }, sameAccountJwt);
      expect(legacyUpsert).not.toHaveBeenCalled();
    });

    test(`${path} task-only credentials find queued tasks by ID and gate reading and replies`, async () => {
      await withClient(path, async (client, session) => {
        const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
        const { tools } = await client.listTools();
        expect(tools.map(({ name }) => name).sort()).toEqual(["getNoteContext", "listTasks", "proposeNote"]);
        expect(tools.find(({ name }) => name === "getNoteContext")?.inputSchema.required).toEqual(["noteIds", "taskId"]);
        expect(tools.find(({ name }) => name === "proposeNote")?.inputSchema.required).toEqual(["content", "requestId", "taskId"]);
        expect(tools.find(({ name }) => name === "listTasks")?.inputSchema.properties).toMatchObject({
          taskId: { type: "integer", exclusiveMinimum: 0, maximum: 2_147_483_647 },
        });
        for (const name of ["searchNotes", "searchBlinko", "getNote", "getTranscript"]) {
          await expect(call(name, { taskOnly: false })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
        }
        await expect(call("getNoteContext", { noteIds: [6], taskOnly: false })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
        await expect(call("proposeNote", { content: "Standalone", requestId: "blocked", taskOnly: false }))
          .rejects.toMatchObject({ code: ErrorCode.InvalidParams });
        expect(findNotes).not.toHaveBeenCalled();
        expect(propose).not.toHaveBeenCalled();

        const queue = await call("listTasks", {});
        expect(queue.structuredContent?.tasks).toHaveLength(10);
        expect(queue.structuredContent?.tasks).not.toContainEqual(limitedTask);
        const targeted = await call("listTasks", { taskId: 101, limit: 1 });
        expect(targeted.structuredContent).toEqual({ success: true, tasks: [limitedTask] });
        expect(findTasks.mock.lastCall?.[0]).toMatchObject({
          where: { id: 101, accountId: 1, connectionId: 12, closedAt: null }, take: 1,
        });
        await expect(call("listTasks", { taskId: 0 })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
        for (const taskId of [71, 103, 104, 999]) {
          const unavailableTask = await call("listTasks", { taskId });
          expect(unavailableTask.structuredContent).toEqual({ success: true, tasks: [] });
          const unavailableContext = await call("getNoteContext", { taskId, noteIds: [1], connectionId: 11, accountId: 2 });
          expect(unavailableContext).toMatchObject({ isError: true, structuredContent: { success: false, error: "Agent task is unavailable" } });
        }
        const outsideTask = await call("getNoteContext", { taskId: 101, noteIds: [6, 7], limit: 1 });
        expect(outsideTask).toMatchObject({ isError: true, structuredContent: { success: false } });
        expect(findNotes).not.toHaveBeenCalled();
        expect(firstRead).not.toHaveBeenCalled();
        expect(findPreviousDraft).not.toHaveBeenCalled();

        const noTranscript = await call("getNoteContext", { taskId: 101, noteIds: [6], includeTranscripts: true });
        expect(noTranscript.structuredContent).toMatchObject({ success: true, notes: [{ source: { noteId: 6 }, content: "😀甲" }] });
        expect(noTranscript.structuredContent?.notes).toEqual([expect.not.objectContaining({ transcripts: expect.anything() })]);
        expect(findNotes.mock.lastCall?.[0].select.transcriptions).toBe(false);
        const withTranscript = await call("getNoteContext", { taskId: 102, noteIds: [6, 2, 3, 5], includeTranscripts: true });
        expect(withTranscript.structuredContent).toMatchObject({
          success: true, notes: [{ source: { noteId: 6 }, transcripts: [{ id: 41, text: "修改版" }, ...[42, 43, 44, 45].map((id) => ({ id }))] }],
          unavailableIds: [2, 3, 5],
        });

        const guarded = await executeProposal({
          context: { content: "Standalone", requestId: "guarded" },
          accountId: 1, origin: { id: 12, name: "Reviewer", taskOnly: true },
        });
        expect(guarded).toMatchObject({ success: false, code: "FORBIDDEN" });
        propose.mockImplementationOnce(executeProposal);
        const wrongConnection = await call("proposeNote", { taskId: 71, content: "Draft", requestId: "wrong", connectionId: 11 });
        expect(wrongConnection).toMatchObject({ isError: true, structuredContent: { success: false, code: "NOT_FOUND" } });
        const reply = await call("proposeNote", { taskId: 101, content: "Draft", requestId: "reply", taskOnly: false });
        expect(reply.structuredContent).toEqual({ success: true, draftId: 51 });
        expect(propose).toHaveBeenLastCalledWith({
          context: { taskId: 101, content: "Draft", requestId: "reply" },
          accountId: 1, origin: { id: 12, name: "Reviewer", taskOnly: true },
        });

        const task = tasks.find(({ id }) => id === 101)!;
        task.closedAt = new Date();
        try {
          expect((await call("listTasks", { taskId: 101 })).structuredContent).toEqual({ success: true, tasks: [] });
          const withdrawn = await call("getNoteContext", { taskId: 101, noteIds: [6] });
          expect(withdrawn).toMatchObject({ isError: true, structuredContent: { success: false, error: "Agent task is unavailable" } });
          expect(findNotes).toHaveBeenCalledTimes(2);
          expect(firstRead).toHaveBeenCalledTimes(2);
        } finally {
          task.closedAt = null;
        }

        revokedConnectionId = 12;
        try {
          const blocked = await post(session.url, rpcCall("getNoteContext", { taskId: 102, noteIds: [6] }), {
            ...session.headers, ...headersFor(taskOnlyConnectionToken),
          });
          expect(blocked.status).toBe(401);
          expect(findNotes).toHaveBeenCalledTimes(2);
        } finally {
          revokedConnectionId = undefined;
        }
      }, taskOnlyConnectionToken);
    });
  }

  test("getNoteContext writes the first read once, after a task source is readable", async () => {
    await withClient("/mcp", async (client) => {
      const task = tasks.find(({ id }) => id === 102)!;
      const read = (noteIds: number[]) => client.callTool({ name: "getNoteContext", arguments: { taskId: task.id, noteIds } });
      const unavailable = await read([2, 3, 5]);
      expect(unavailable.structuredContent).toMatchObject({ success: true, notes: [], unavailableIds: [2, 3, 5] });
      expect(firstRead).not.toHaveBeenCalled();

      const errorLog = spyOn(console, "error").mockImplementation(() => {});
      try {
        findNotes.mockRejectedValueOnce(new Error("PRIVATE_READ_FIXTURE"));
        expect(await read([6])).toMatchObject({ isError: true, structuredContent: { success: false } });
      } finally {
        errorLog.mockRestore();
      }
      expect(task.firstReadAt).toBeNull();
      expect(firstRead).not.toHaveBeenCalled();

      const readResult = await read([2, 6]);
      expect(readResult.structuredContent).toMatchObject({ success: true, notes: [{ source: { noteId: 6 } }], unavailableIds: [2] });
      const firstReadAt = task.firstReadAt;
      expect(firstReadAt).toBeInstanceOf(Date);
      expect(firstRead).toHaveBeenCalledWith({ where: { id: task.id, firstReadAt: null }, data: { firstReadAt } });
      await read([6]);
      expect(task.firstReadAt).toBe(firstReadAt);
      expect(firstRead).toHaveBeenCalledTimes(1);
    }, taskOnlyConnectionToken);
    await withClient("/mcp", async (client) => {
      const standalone = await client.callTool({ name: "getNoteContext", arguments: { noteIds: [6] } });
      expect(standalone.structuredContent).not.toHaveProperty("previousReply");
      expect(firstRead).toHaveBeenCalledTimes(1);
      expect(findPreviousDraft).not.toHaveBeenCalled();
    }, connectionToken);
  });

  test("follow-up context returns one scoped reply within the shared Unicode budget", async () => {
    await withClient("/mcp", async (client) => {
      const read = (noteIds: number[], maxChars: number, includeTranscripts = false) => client.callTool({
        name: "getNoteContext", arguments: { taskId: followUpTask.id, noteIds, maxChars, includeTranscripts },
      });
      const limited = await read([6, 1], 19, true);
      const context = limited.structuredContent as {
        notes: { content: string; transcripts: { text: string }[] }[];
        previousReply: { instruction: string; content: string; truncated: boolean };
      };
      expect(limited.structuredContent).toMatchObject({
        success: true, truncated: true, notes: [{ content: "😀甲" }, { content: "" }],
        previousReply: { instruction: "旧问", content: "旧答🙂旧", truncated: true },
      });
      expect(context.notes[0].transcripts[0].text).toBe("修改版");
      const allText = context.notes.flatMap(({ content, transcripts }) => [content, ...transcripts.map(({ text }) => text)]);
      allText.push(context.previousReply.instruction, context.previousReply.content);
      expect([...allText.join("")]).toHaveLength(19);
      expect(findPreviousDraft).toHaveBeenCalledTimes(1);
      expect(findPreviousDraft.mock.lastCall?.[0].where).toEqual({
        id: 201, accountId: 1, originId: 12, task: { is: { accountId: 1, connectionId: 12, closedAt: { not: null } } },
      });

      const spare = await read([6], 10);
      expect(spare.structuredContent).toMatchObject({
        notes: [{ content: "😀甲", truncated: false }], truncated: true,
        previousReply: { instruction: "旧问", content: "旧答🙂旧答🙂", truncated: true },
      });
      const complete = await read([6], 6000);
      expect(complete.structuredContent?.previousReply).toEqual({
        instruction: previousTask.instruction, content: previousDraft.content, truncated: false,
      });
      expect(complete.structuredContent?.truncated).toBe(false);
      expect(firstRead).toHaveBeenCalledTimes(1);
    }, taskOnlyConnectionToken);
  });

  test("unavailable follow-up replies fail closed before reading sources or marking the task", async () => {
    await withClient("/sse", async (client) => {
      const task = tasks.find(({ id }) => id === followUpTask.id)!;
      for (const previousDraftId of [202, 203, 204, 205, 206, 207, 999]) {
        task.previousDraftId = previousDraftId;
        const blocked = await client.callTool({
          name: "getNoteContext",
          arguments: { taskId: task.id, noteIds: [6], previousDraftId: 201, accountId: 2, originId: 11 },
        });
        expect(blocked).toMatchObject({
          isError: true, structuredContent: { success: false, error: "Previous task reply is unavailable" },
        });
        expect(blocked.structuredContent).not.toHaveProperty("previousReply");
      }
      expect(findNotes).not.toHaveBeenCalled();
      expect(firstRead).not.toHaveBeenCalled();
      expect(task.firstReadAt).toBeNull();
    }, taskOnlyConnectionToken);
  });

  test("search combines literal keywords, tags, dates and limits without returning full note bodies", async () => {
    await withClient("/mcp", async (client) => {
      const filtered = await client.callTool({ name: "searchNotes", arguments: {
        query: " beta 100%_ ", tag: "#实验", startDate: "2026-12-03T08:00:00+08:00", endDate: "2026-12-04", limit: 1,
      } });
      const result = filtered.structuredContent as { notes: Array<{ summary: string }>; hasMore: boolean };
      expect(result).toMatchObject({ notes: [{
        id: 1, createdAt: "2026-12-03T00:00:00.000Z", tags: [{ id: 17, name: "实验" }], summaryTruncated: true,
      }], hasMore: false });
      expect(result.notes[0]).not.toHaveProperty("content");
      expect(result.notes[0].summary).toHaveLength(240);
      expect(result.notes[0].summary).toStartWith("Beta 100%_ ");
      expect(findNotes.mock.lastCall?.[0].where.content.contains).toBe("beta 100\\%\\_");
      const limited = await client.callTool({ name: "searchNotes", arguments: { tag: 17, endDate: "2026-12-04", limit: 1 } });
      expect(limited.structuredContent).toMatchObject({ notes: [{ id: 1 }], hasMore: true });
      const tagMatch = await client.callTool({ name: "searchNotes", arguments: { tag: "#work%_" } });
      expect(tagMatch.structuredContent).toMatchObject({ notes: [{ id: 7 }] });
      expect(findNotes.mock.lastCall?.[0].where.tags.some.tag.name.equals).toBe("work\\%\\_");
      const noMatch = await client.callTool({ name: "searchNotes", arguments: { query: "  ", startDate: "2026-12-08" } });
      expect(noMatch.structuredContent).toEqual({ success: true, notes: [], hasMore: false });
      expect(noMatch.isError).toBeUndefined();
    });
  });

  test("context preserves order, account boundaries and a shared Unicode text budget", async () => {
    await withClient("/mcp", async (client) => {
      const batch = await client.callTool({ name: "getNoteContext", arguments: {
        noteIds: [2, 1, 2, 3, 999, 4, 5, 6], limit: 6, token: otherToken, accountId: 2,
      } });
      expect(batch.structuredContent).toMatchObject({
        notes: [{ source: { noteId: 1 } }, { source: { noteId: 4 } }],
        unavailableIds: [2, 3, 999, 5], omittedIds: [6], truncated: true,
      });
      expect(findNotes.mock.lastCall?.[0].where).toEqual({ accountId: 1, isRecycle: false, id: { in: [2, 1, 3, 999, 4, 5] } });

      const unavailable = await client.callTool({ name: "getNoteContext", arguments: { noteIds: [2, 3, 999, 5] } });
      expect(unavailable.structuredContent).toEqual({ success: true, notes: [], unavailableIds: [2, 3, 999, 5], omittedIds: [], truncated: false });
      expect(unavailable.isError).toBeUndefined();

      const defaultLimit = await client.callTool({ name: "getNoteContext", arguments: { noteIds: [1, 2, 3, 4, 5, 6] } });
      expect(defaultLimit.structuredContent).toMatchObject({ omittedIds: [6] });

      const limited = await client.callTool({ name: "getNoteContext", arguments: {
        noteIds: [6, 1], maxChars: 4, includeTranscripts: true,
      } });
      const notes = limited.structuredContent?.notes as any[];
      expect(notes[0]).toMatchObject({ content: "😀甲", contentTruncated: false, transcriptsTruncated: true, truncated: true });
      expect(notes[0].transcripts).toHaveLength(5);
      expect(notes[0].transcripts[0]).toEqual({ id: 41, attachmentId: 10, text: "修改", truncated: true });
      expect(notes[1]).toMatchObject({ content: "", contentTruncated: true, truncated: true });
      const text = notes.flatMap((note) => [note.content, ...note.transcripts.map((transcript: { text: string }) => transcript.text)]).join("");
      expect([...text]).toHaveLength(4);

      const transcriptCap = await client.callTool({ name: "getNoteContext", arguments: { noteIds: [6], includeTranscripts: true } });
      const [first] = transcriptCap.structuredContent?.notes as any[];
      expect(first.transcriptsTruncated).toBe(true);
      expect(first.transcripts).toHaveLength(5);
      expect(first.transcripts[1]).toEqual({ id: 42, attachmentId: null, text: "raw 42", truncated: false });
      expect(JSON.stringify(first)).not.toContain("unedited recording");
    });

    await withClient("/mcp", async (client) => {
      const context = await client.callTool({ name: "getNoteContext", arguments: { noteIds: [1, 2, 3] } });
      expect(context.structuredContent).toMatchObject({ notes: [{ source: { noteId: 2 } }, { source: { noteId: 3 } }], unavailableIds: [1] });
    }, otherToken);
  });

  test("MCP distinguishes validation and execution failures and keeps private exceptions out of logs", async () => {
    await withClient("/mcp", async (client) => {
      for (const args of [
        { noteIds: [] }, { noteIds: [0] }, { noteIds: [1.5] }, { noteIds: [2_147_483_648] },
        { noteIds: Array.from({ length: 21 }, (_, i) => i + 1) },
        { noteIds: [1], limit: 21 }, { noteIds: [1], maxChars: 20_001 },
      ]) {
        await expect(client.callTool({ name: "getNoteContext", arguments: args })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
      }
      await expect(client.callTool({ name: "searchNotes", arguments: { startDate: "2026-02-29" } })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
      await expect(client.callTool({ name: "searchNotes", arguments: { query: "Beta\0" } })).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
      const range = await client.callTool({ name: "searchNotes", arguments: { startDate: "2026-12-04", endDate: "2026-12-03" } });
      expect(range).toMatchObject({ isError: true, structuredContent: { success: false, error: "startDate must be earlier than endDate" } });
      expect(findNotes).not.toHaveBeenCalled();

      const missingLegacy = await client.callTool({ name: "getNote", arguments: { id: 999 } });
      expect(missingLegacy).toMatchObject({ isError: true, structuredContent: { success: false } });
      const booleanLegacy = await client.callTool({ name: "deleteBlinko", arguments: { ids: [] } });
      expect(booleanLegacy).toMatchObject({ content: [{ type: "text", text: "true" }] });
      expect(booleanLegacy.isError).toBeUndefined();

      const errorLog = spyOn(console, "error").mockImplementation(() => {});
      try {
        findNotes.mockRejectedValueOnce(new Error("PRIVATE_NOTE_BODY"));
        const failure = await client.callTool({ name: "getNoteContext", arguments: { noteIds: [1] } });
        expect(failure).toMatchObject({ isError: true, structuredContent: { success: false, error: "Tool execution failed" } });
        expect(JSON.stringify({ failure, logs: errorLog.mock.calls })).not.toContain("PRIVATE_NOTE_BODY");
      } finally {
        errorLog.mockRestore();
      }
    });
  });
});
