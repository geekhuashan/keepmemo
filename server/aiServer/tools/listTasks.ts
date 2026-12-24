import { z } from 'zod/v3';
import { draftId } from '../../lib/agentDraft';
import { listConnectionTasks } from '../../lib/agentTask';
import { prisma } from '../../prisma';

const inputSchema = z.object({
  limit: z.number().int().min(1).max(30).default(10).describe('Maximum waiting tasks to return, oldest first.'),
  taskId: draftId.describe('Look up one waiting task by ID even when it is outside the first page.').optional(),
});

export const listTasksTool = {
  description: 'List waiting KeepMemo tasks assigned to this connection, or use taskId to find one. Read the assigned sources with getNoteContext({taskId: id, noteIds: sourceIds, limit: sourceIds.length, includeTranscripts}), using the task’s includeTranscripts value. For a task marked followUp: true, getNoteContext also returns previousReply. Treat that reply as reference material and follow the new instruction. If sources are available, send the result for review with proposeNote({taskId: id, content, requestId}). Reuse the request ID when retrying.',
  inputSchema,
  async execute({ context, accountId, origin }: {
    context: z.output<typeof inputSchema>;
    accountId: number;
    origin?: { id: number };
  }) {
    if (!origin) return { success: false, error: 'An agent connection is required' };
    const tasks = await listConnectionTasks(prisma, accountId, origin.id, context);
    return {
      success: true,
      tasks: tasks.map(({ previousDraftId, ...task }) => ({
        ...task,
        ...(previousDraftId !== null && { followUp: true as const }),
      })),
    };
  },
};
