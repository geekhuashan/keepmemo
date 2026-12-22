import { userCaller } from '@server/routerTrpc/_app';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod/v3';
import { verifyToken } from '@server/lib/helper';

// Mastra 0.13's createTool types are incompatible with the repository's Zod v3 compatibility export.
// @ts-ignore
export const appendToNoteTool = createTool({
  id: 'append-to-keepmemo-note-tool',
  description: 'Append text to an existing KeepMemo note. This operation requires confirmed=true because it changes user data.',
  // @ts-ignore
  inputSchema: z.object({
    id: z.number().describe('The note ID'),
    content: z.string().min(1).describe('Text to append to the note'),
    confirmed: z.boolean().default(false).describe('Set true only after the user confirms the edit'),
    token: z.string().optional().describe('internal use, do not pass!'),
  }),
  execute: async ({ context, runtimeContext }) => {
    const accountId = Number(runtimeContext?.get('accountId') || (await verifyToken(context.token))?.sub);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return { success: false, error: 'Authentication failed' };
    }

    if (!context.confirmed) {
      return {
        success: false,
        requiresConfirmation: true,
        message: `Appending the following text to note ${context.id} requires confirmation: ${context.content}`,
      };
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
      if (!note) {
        return { success: false, error: 'Note not found or you do not have permission to edit it' };
      }

      const content = note.content.trim()
        ? `${note.content.trim()}\n\n${context.content.trim()}`
        : context.content.trim();
      const updated = await caller.notes.upsert({
        id: note.id,
        content,
        type: -1,
        attachments: note.attachments.map((attachment) => ({
          name: attachment.name,
          path: attachment.path,
          size: Number(attachment.size),
          type: attachment.type,
        })),
      });

      return { success: true, note: updated };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
});
