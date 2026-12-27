import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, ModalContent } from '@heroui/react';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { useHistoryBack } from '@/lib/hooks';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { UserStore } from '@/store/user';
import { AgentContext, type AgentTab } from './context';
import { Organize } from './Organize';
import { Drafts } from './Drafts';
import { Connections, useConnections } from './Connections';
import './agent.css';

export const AgentHost = observer(({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const blinko = RootStore.Get(BlinkoStore);
  const user = RootStore.Get(UserStore);
  const [pending, setPending] = useState(0);
  const [tab, setTab] = useState<AgentTab>();
  const [initialIds, setInitialIds] = useState<number[]>();
  const [sentId, setSentId] = useState<number>();
  const [savedId, setSavedId] = useState<number>();
  const [dirty, setDirty] = useState(false);
  const [customInstruction, setCustomInstruction] = useState(false);
  const draftBack = useRef<() => void>();
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const agents = useConnections(!!tab && (tab !== 'drafts' || !!initialIds));

  const refreshCount = useCallback(async () => {
    if (!user.id || document.hidden || !blinko.isOnline) return;
    const current = ++revision.current;
    try {
      const count = await api.agentDraft.count.query();
      if (current === revision.current) setPending(count);
    } catch {
      // Clear stale badge if drafts endpoint is unreachable.
      if (current === revision.current) setPending(0);
    }
  }, [user.id, blinko.isOnline]);

  useEffect(() => {
    refreshCount();
    const timer = window.setInterval(refreshCount, 60000);
    window.addEventListener('focus', refreshCount);
    document.addEventListener('visibilitychange', refreshCount);
    return () => {
      revision.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshCount);
      document.removeEventListener('visibilitychange', refreshCount);
    };
  }, [refreshCount, blinko.updateTicker]);

  const open = useCallback((next?: AgentTab, ids: number[] = []) => {
    const start = next || (pending ? 'drafts' : 'organize');
    setInitialIds(start === 'organize' ? ids : undefined);
    setSentId(undefined);
    setSavedId(undefined);
    setDirty(false);
    setCustomInstruction(false);
    setTab(start);
    refreshCount();
  }, [pending, refreshCount]);

  const discard = () => !(dirty || customInstruction) || window.confirm(t('agent-discard-edits'));
  const close = () => {
    if (busy || !discard()) return false;
    setTab(undefined);
    refreshCount();
  };

  useHistoryBack({
    state: !!tab, historyState: 'memoAgent',
    onStateChange: () => {
      if (busy) return false;
      if (tab === 'drafts' && draftBack.current) {
        draftBack.current();
        return false;
      }
      if (tab === 'connections' && initialIds) {
        setTab('organize');
        return false;
      }
      return close();
    },
  });

  const saved = (id: number) => {
    setDirty(false);
    if (tab === 'organize') setCustomInstruction(false);
    setSavedId(id);
    blinko.updateTicker++;
  };

  const sent = (id: number) => {
    setDirty(false);
    setCustomInstruction(false);
    setInitialIds(undefined);
    setSavedId(undefined);
    setSentId(id);
    setTab('drafts');
  };

  const tabs: AgentTab[] = ['organize', 'drafts', 'connections'];

  return (
    <AgentContext.Provider value={{ pending, open }}>
      {children}
      <Modal isOpen={!!tab} onClose={close} hideCloseButton isDismissable={!busy} isKeyboardDismissDisabled={busy}
        placement="center" scrollBehavior="inside" backdrop="opaque"
        classNames={{ base: 'keepmemo-agent', wrapper: 'keepmemo-agent-wrap', backdrop: 'keepmemo-agent-shade' }}>
        <ModalContent aria-label={t('agent-title')}>
          <div className="km-agent-title">
            <Icon icon="tabler:stars" width={22} height={22} />
            <h2>{t('memo-assistant')}</h2>
            <button type="button" className="keepmemo-icon ml-auto" onClick={close} disabled={busy} aria-label={t('close')}>
              <Icon icon="tabler:x" width={20} height={20} />
            </button>
          </div>
          <nav className="km-tabs" aria-label={t('agent-title')}>
            {tabs.map(key => (
              <button key={key} type="button" aria-pressed={key === tab} disabled={busy} onClick={() => {
                if (tab !== key && (!dirty || window.confirm(t('agent-discard-edits')))) {
                  setDirty(false);
                  if (dirty && tab === 'organize') {
                    setInitialIds(undefined);
                    setCustomInstruction(false);
                  }
                  if (key === 'organize' && !initialIds) setInitialIds([]);
                  setSentId(undefined);
                  setTab(key);
                }
              }}>
                {t('agent-' + key)}
                {key === 'drafts' && pending > 0 && <span className="keepmemo-counter">{pending}</span>}
              </button>
            ))}
          </nav>
          {savedId && (
            <div className="km-saved" role="status">
              <span>{t('agent-saved')}</span>
              <button type="button" disabled={busy} onClick={() => {
                if (!discard()) return;
                setTab(undefined);
                navigate('/detail?id=' + savedId, { replace: !!window.history.state?.memoAgent, state: { fromAgent: true } });
              }}>{t('agent-open-note')} →</button>
            </div>
          )}
          {initialIds && (
            <div className="km-agent-body" hidden={tab !== 'organize'}>
              <Organize initialIds={initialIds} onSave={saved} setDirty={setDirty} setBusy={setBusy}
                agents={agents} setCustomInstruction={setCustomInstruction} onSend={sent} connect={() => setTab('connections')} />
            </div>
          )}
          {tab === 'drafts' && (
            <div className="km-agent-body">
              <Drafts onSave={saved} back={draftBack} sentId={sentId} refreshCount={refreshCount} setDirty={setDirty} setBusy={setBusy} />
            </div>
          )}
          {tab === 'connections' && (
            <div className="km-agent-body">
              <Connections setBusy={setBusy} agents={agents} onReturn={initialIds ? () => setTab('organize') : undefined} />
            </div>
          )}
        </ModalContent>
      </Modal>
    </AgentContext.Provider>
  );
});
