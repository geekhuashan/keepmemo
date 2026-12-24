import express from 'express';
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest, type CallToolResult, type ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { getTokenFromRequest } from '@server/lib/helper';
import { resolveAgentConnection } from '@server/lib/agentConnection';
import { searchBlinkoTool } from '@server/aiServer/tools/searchBlinko';
import { upsertBlinkoTool } from '@server/aiServer/tools/createBlinko';
import { updateBlinkoTool } from '@server/aiServer/tools/updateBlinko';
import { deleteBlinkoTool } from '@server/aiServer/tools/deleteBlinko';
import { getNoteTool } from '@server/aiServer/tools/getNote';
import { getTranscriptTool } from '@server/aiServer/tools/getTranscript';
import { getNoteContextTool, searchNotesTool } from '@server/aiServer/tools/noteReader';
import { listTasksTool } from '@server/aiServer/tools/listTasks';
import { proposeNoteTool } from '@server/aiServer/tools/proposeNote';
import { appendToNoteTool } from '@server/aiServer/tools/appendToNote';
import { createCommentTool } from '@server/aiServer/tools/createComment';
import { webSearchTool } from '@server/aiServer/tools/webSearch';
import { webExtra } from '@server/aiServer/tools/webExtra';
import {
  createScheduledTaskTool,
  deleteScheduledTaskTool,
  listScheduledTasksTool,
} from '@server/aiServer/tools/scheduledTask';

const router = express.Router();

router.use(express.json());
router.use((_req, res, next) => {
  res.append('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  next();
});

type AuthContext = {
  id: string;
  role: string;
  token: string;
} & (
  { connectionId: null; taskOnly: false }
  | { connectionId: number; connectionName: string; taskOnly: boolean }
);
interface StreamableSession {
  authContext: AuthContext;
  transport: StreamableHTTPServerTransport;
}

interface SseSession {
  authContext: AuthContext;
  transport: SSEServerTransport;
}

const streamableSessions = new Map<string, StreamableSession>();
const sseSessions = new Map<string, SseSession>();

function getFirstString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0];
  }

  return undefined;
}

function isInitializationPayload(payload: unknown): boolean {
  return isInitializeRequest(payload)
    || (Array.isArray(payload) && payload.some(message => isInitializeRequest(message)));
}

function getStreamableSessionId(req: express.Request): string | undefined {
  return getFirstString(req.headers['mcp-session-id']);
}

function getSseSessionId(req: express.Request): string | undefined {
  return getFirstString(req.query.sessionId);
}

async function authenticateRequest(req: express.Request, res: express.Response): Promise<AuthContext | null> {
  try {
    const authorization = req.headers.authorization;
    let authContext: AuthContext | null = null;
    if (authorization?.startsWith('Bearer km_')) {
      authContext = await resolveAgentConnection(authorization.slice(7));
    } else {
      const legacy = await getTokenFromRequest(req, { allowScoped: true });
      if (legacy?.permissions !== undefined) {
        res.status(403).json({ error: 'This token cannot access MCP' });
        return null;
      }
      if (legacy && !legacy.requiresTwoFactor) {
        authContext = { id: legacy.id, role: legacy.role, token: legacy.token, connectionId: null, taskOnly: false };
      }
    }

    const accountId = Number(authContext?.id);
    if (!authContext || !Number.isInteger(accountId) || accountId <= 0 || accountId > 2_147_483_647) {
      res.status(401).json({ error: 'Unauthorized' });
      return null;
    }

    req.user = authContext.token;
    return authContext;
  } catch {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }
}

function isSameSessionUser(currentAuth: AuthContext, sessionAuth: AuthContext): boolean {
  return currentAuth.id === sessionAuth.id
    && currentAuth.role === sessionAuth.role
    && currentAuth.connectionId === sessionAuth.connectionId
    && currentAuth.taskOnly === sessionAuth.taskOnly;
}

async function authenticateSessionRequest(
  req: express.Request,
  res: express.Response,
  sessionAuth: AuthContext,
): Promise<AuthContext | null> {
  const authContext = await authenticateRequest(req, res);
  if (!authContext) {
    return null;
  }

  if (!isSameSessionUser(authContext, sessionAuth)) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }

  return authContext;
}

function sendJsonRpcError(res: express.Response, status: number, message: string) {
  res.status(status).json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message,
    },
    id: null,
  });
}

function logTransportError(protocol: 'streamable' | 'sse', sessionId?: string) {
  const label = protocol === 'streamable' ? 'MCP Streamable' : 'MCP SSE';
  console.error(`[${label}][${sessionId || 'unknown'}] Transport error`);
}

function toolExecutionError(error = 'Tool execution failed'): CallToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: error }],
    structuredContent: { success: false, error },
  };
}

function cleanupTransport(
  protocol: 'streamable' | 'sse',
  sessionId: string,
) {
  if (protocol === 'streamable') {
    if (!streamableSessions.delete(sessionId)) {
      return;
    }
    console.log(`[MCP Streamable] Session closed: ${sessionId}`);
    return;
  }

  if (!sseSessions.delete(sessionId)) {
    return;
  }
  console.log(`[MCP SSE] Session closed: ${sessionId}`);
}

function createBlinkoMcpServer(getAuthContext: () => AuthContext) {
  const server = new McpServer({
    name: 'keepmemo-mcp-server',
    version: '1.0.0',
  });

  const createToolWithContext = (
    toolName: string,
    tool: any,
    { scope = 'legacy', allowTaskOnly = false, annotations }: {
      scope?: 'legacy' | 'connection' | 'both';
      allowTaskOnly?: boolean;
      annotations?: ToolAnnotations;
    } = {},
  ) => {
    const canUseTool = (auth: AuthContext) => (
      (!auth.taskOnly || allowTaskOnly) && (scope === 'both' || scope === (auth.connectionId === null ? 'legacy' : 'connection'))
    );
    const sessionAuth = getAuthContext();
    if (!canUseTool(sessionAuth)) return;
    const inputSchema = sessionAuth.taskOnly ? tool.taskOnlyInputSchema ?? tool.inputSchema : tool.inputSchema;
    const { token: tokenSchema, ...mcpSchema } = inputSchema.shape;

    server.registerTool(
      toolName,
      {
        description: tool.description || '',
        inputSchema: mcpSchema,
        annotations,
      },
      async (args: Record<string, unknown>): Promise<CallToolResult> => {
        try {
          const authContext = getAuthContext();
          if (!canUseTool(authContext)) {
            return toolExecutionError('This credential cannot use the requested tool');
          }
          const result: unknown = await tool.execute({
            context: tokenSchema ? { ...args, token: authContext.token } : args,
            accountId: Number(authContext.id),
            ...(authContext.connectionId !== null && {
              origin: { id: authContext.connectionId, name: authContext.connectionName, taskOnly: authContext.taskOnly },
            }),
          });

          // Legacy tools return plain strings for failures.
          if (typeof result === 'string') return toolExecutionError();
          const structuredContent = result && typeof result === 'object' && !Array.isArray(result)
            ? result as Record<string, unknown>
            : undefined;

          return {
            content: [{ type: 'text', text: JSON.stringify(result) ?? 'null' }],
            structuredContent,
            ...(structuredContent?.success === false && { isError: true }),
          };
        } catch {
          console.error(`MCP tool ${toolName} failed`);
          return toolExecutionError();
        }
      },
    );
  };

  createToolWithContext('searchBlinko', searchBlinkoTool);
  createToolWithContext('upsertBlinko', upsertBlinkoTool);
  createToolWithContext('updateBlinko', updateBlinkoTool);
  createToolWithContext('deleteBlinko', deleteBlinkoTool);
  createToolWithContext('getNote', getNoteTool);
  createToolWithContext('getTranscript', getTranscriptTool);
  const connectionRead = { scope: 'both', annotations: { readOnlyHint: true, openWorldHint: false } } as const;
  createToolWithContext('searchNotes', searchNotesTool, connectionRead);
  createToolWithContext('getNoteContext', getNoteContextTool, { ...connectionRead, allowTaskOnly: true });
  createToolWithContext('listTasks', listTasksTool, { ...connectionRead, scope: 'connection', allowTaskOnly: true });
  createToolWithContext('proposeNote', proposeNoteTool, { scope: 'both', allowTaskOnly: true });
  createToolWithContext('appendToNote', appendToNoteTool);
  createToolWithContext('createComment', createCommentTool);
  createToolWithContext('webSearch', webSearchTool);
  createToolWithContext('webExtra', webExtra);
  createToolWithContext('createScheduledTask', createScheduledTaskTool);
  createToolWithContext('deleteScheduledTask', deleteScheduledTaskTool);
  createToolWithContext('listScheduledTasks', listScheduledTasksTool);

  return server;
}

async function createStreamableTransport(authContext: AuthContext): Promise<StreamableHTTPServerTransport> {
  let transport!: StreamableHTTPServerTransport;
  const session: StreamableSession = {
    authContext,
    transport: undefined as unknown as StreamableHTTPServerTransport,
  };
  const server = createBlinkoMcpServer(() => session.authContext);

  transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (sessionId) => {
      session.transport = transport;
      streamableSessions.set(sessionId, session);
      console.log(`[MCP Streamable] Session initialized: ${sessionId}`);
    },
  });
  session.transport = transport;

  transport.onclose = () => {
    if (transport.sessionId) {
      cleanupTransport('streamable', transport.sessionId);
    }
  };
  transport.onerror = () => {
    logTransportError('streamable', transport.sessionId);
  };

  await server.connect(transport);
  return transport;
}

async function createSseTransport(
  authContext: AuthContext,
  res: express.Response,
): Promise<SSEServerTransport> {
  const transport = new SSEServerTransport('/messages', res);
  const sessionId = transport.sessionId;
  const session: SseSession = { authContext, transport };
  const server = createBlinkoMcpServer(() => session.authContext);
  sseSessions.set(sessionId, session);
  console.log(`[MCP SSE] Session initialized: ${sessionId}`);

  transport.onclose = () => {
    cleanupTransport('sse', sessionId);
  };
  transport.onerror = () => {
    logTransportError('sse', sessionId);
  };

  res.on('close', () => {
    cleanupTransport('sse', sessionId);
  });

  await server.connect(transport);
  return transport;
}

router.all('/mcp', async (req, res) => {
  try {
    const sessionId = getStreamableSessionId(req);

    if (sessionId) {
      if (sseSessions.has(sessionId)) {
        sendJsonRpcError(res, 400, 'Bad Request: Session exists but uses the legacy SSE transport');
        return;
      }

      const existingSession = streamableSessions.get(sessionId);
      if (!existingSession) {
        sendJsonRpcError(res, 404, 'MCP session not found');
        return;
      }

      const authContext = await authenticateSessionRequest(req, res, existingSession.authContext);
      if (!authContext) {
        return;
      }
      existingSession.authContext = authContext;

      await existingSession.transport.handleRequest(req, res, req.body);
      return;
    }

    if (req.method === 'GET') {
      res.setHeader('Allow', 'POST');
      res.status(405).end();
      return;
    }

    if (req.method !== 'POST') {
      sendJsonRpcError(res, 400, 'Bad Request: No valid session ID provided');
      return;
    }

    if (!isInitializationPayload(req.body)) {
      sendJsonRpcError(res, 400, 'Bad Request: Streamable HTTP sessions must start with initialize');
      return;
    }

    const authContext = await authenticateRequest(req, res);
    if (!authContext) {
      return;
    }

    const transport = await createStreamableTransport(authContext);
    await transport.handleRequest(req, res, req.body);
  } catch {
    logTransportError('streamable', getStreamableSessionId(req));

    if (!res.headersSent) {
      sendJsonRpcError(res, 500, 'Internal server error');
    }
  }
});

router.get('/sse', async (req, res) => {
  const authContext = await authenticateRequest(req, res);
  if (!authContext) {
    return;
  }

  try {
    await createSseTransport(authContext, res);
  } catch {
    logTransportError('sse');

    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

router.post('/messages', async (req, res) => {
  const sessionId = getSseSessionId(req);

  if (!sessionId) {
    sendJsonRpcError(res, 400, 'Bad Request: Missing sessionId query parameter');
    return;
  }

  if (streamableSessions.has(sessionId)) {
    sendJsonRpcError(res, 400, 'Bad Request: Session exists but uses the Streamable HTTP transport');
    return;
  }

  const existingSession = sseSessions.get(sessionId);
  if (!existingSession) {
    sendJsonRpcError(res, 404, 'MCP session not found');
    return;
  }

  try {
    const authContext = await authenticateSessionRequest(req, res, existingSession.authContext);
    if (!authContext) {
      return;
    }
    existingSession.authContext = authContext;

    await existingSession.transport.handlePostMessage(req, res, req.body);
  } catch {
    logTransportError('sse', sessionId);

    if (!res.headersSent) {
      sendJsonRpcError(res, 500, 'Internal server error');
    }
  }
});

export default router;
