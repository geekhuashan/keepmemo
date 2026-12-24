import { agentDraftError, proposeNoteInput, requireDraftAccountId, submitAgentDraft } from '../../lib/agentDraft';
import { prisma } from '../../prisma';

export const proposeNoteTool = {
  description: 'Send a note or to-do to the KeepMemo user for review. For an assigned task, pass its taskId from listTasks and let KeepMemo use the assigned type and sources. Task-only connections must pass taskId. With broader access, standalone proposals can cite up to eight owned notes. Reuse the same request ID when retrying.',
  inputSchema: proposeNoteInput,
  taskOnlyInputSchema: proposeNoteInput.required({ taskId: true }),
  async execute({ context, accountId, origin }: {
    context: unknown;
    accountId: number;
    origin?: { id: number; name: string; taskOnly?: boolean };
  }) {
    try {
      const ownerId = requireDraftAccountId(accountId);
      const proposal = proposeNoteInput.safeParse(context);
      if (!proposal.success) {
        return { success: false, code: 'BAD_REQUEST', error: 'Invalid draft proposal' };
      }
      if (origin?.taskOnly && proposal.data.taskId === undefined) {
        return { success: false, code: 'FORBIDDEN', error: 'Task-only connections must provide a task ID' };
      }
      const result = await submitAgentDraft(prisma, ownerId, proposal.data, origin);
      return { success: true, ...result };
    } catch (error) {
      const safeError = agentDraftError(error);
      return { success: false, code: safeError.code, error: safeError.message };
    }
  },
};
