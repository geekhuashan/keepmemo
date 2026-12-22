import { userCaller } from '@server/routerTrpc/_app';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod/v3';
import { verifyToken } from '@server/lib/helper';

// Mastra 0.13's createTool types are incompatible with the repository's Zod v3 compatibility export.
// @ts-ignore
export const getNoteTool = createTool({
  id: 'get-keepmemo-note-tool',
  description: 'Read one KeepMemo note, including its attachments and note references.',
  // @ts-ignore
  inputSchema: z.object({
    id: z.number().describe('The note ID'),
    token: z.string().optional().describe('internal use, do not pass!'),
  }),
  execute: async ({ context, runtimeContext }) => {
    const accountId = Number(runtimeContext?.get('accountId') || (await verifyToken(context.token))?.sub);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return { success: false, error: 'Authentication failed' };
    }

    try {
      const caller = userCaller({
        id: String(accountId),
        exp: 0,
        iat: 0,
        name: 'KeepMemo Agent',
        sub: String(accountId),
        role: 'user',
      });
      const note = await caller.notes.detail({ id: context.id });
      return note
        ? { success: true, note }
        : { success: false, error: 'Note not found or you do not have permission to read it' };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
});
