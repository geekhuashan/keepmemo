import { createContext, useContext } from 'react';

export type AgentTab = 'organize' | 'drafts' | 'connections';

export { requestId } from '@/lib/requestId';

export const AgentContext = createContext<{
  pending: number;
  open: (tab?: AgentTab, ids?: number[]) => void;
}>({ pending: 0, open: () => {} });

export const useAgent = () => useContext(AgentContext);
