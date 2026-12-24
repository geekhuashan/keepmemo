import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/trpc';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import dayjs from '@/lib/dayjs';
import { CopyButton } from './ResultEditor';
import { Icon } from '@/components/Common/Iconify/icons';

type Connection = Awaited<ReturnType<typeof api.agentConnection.list.query>>[number];
type Credential = Awaited<ReturnType<typeof api.agentConnection.create.mutate>>;

export function useConnections(enabled: boolean) {
  const [connections, setConnections] = useState<Connection[]>();
  const [target, setTarget] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const reload = useCallback(() => setRetry(value => value + 1), []);

  useEffect(() => {
    if (!enabled) {
      setConnections(undefined);
      setTarget(undefined);
      return;
    }
    let active = true;
    setFailed(false);
    api.agentConnection.list.query().then(items => {
      if (!active) return;
      setConnections(items);
      setTarget(current => current ?? items[0]?.id.toString());
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [enabled, retry]);

  return { connections, setConnections, target, setTarget, failed, reload };
}

export function Connections({ setBusy, agents, onReturn }: {
  onReturn?: () => void;
  setBusy: (value: boolean) => void;
  agents: ReturnType<typeof useConnections>;
}) {
  const { t } = useTranslation();
  const { connections, setConnections, failed, reload } = agents;
  const [name, setName] = useState('');
  const [taskOnly, setTaskOnly] = useState(true);
  const [credential, setCredential] = useState<Credential>();
  const [revoking, setRevoking] = useState<number>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [transport, setTransport] = useState('/mcp');
  useEffect(() => {
    const refresh = () => { if (!document.hidden && !working) reload(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [working, reload]);
  const endpoint = getBlinkoEndpoint(transport);
  const codexConfig = [
    '[mcp_servers.keepmemo]',
    'url = ' + JSON.stringify(getBlinkoEndpoint('/mcp')),
    'bearer_token_env_var = "KEEPMEMO_MCP_TOKEN"',
  ].join('\n');

  const update = async (id?: number) => {
    if (working) return;
    setWorking(true);
    setBusy(true);
    setError('');
    try {
      if (id) {
        await api.agentConnection.revoke.mutate({ id });
        setConnections(items => items?.filter(item => item.id !== id));
        if (credential?.id === id) setCredential(undefined);
        setRevoking(undefined);
      } else {
        const created = await api.agentConnection.create.mutate({ name: name.trim(), taskOnly });
        const summary: Connection = {
          id: created.id,
          name: created.name,
          taskOnly: created.taskOnly,
          createdAt: created.createdAt,
          lastUsedAt: created.lastUsedAt,
        };
        setConnections(items => [summary, ...(items ?? [])]);
        setCredential(created);
        agents.setTarget(String(created.id));
        setName('');
        setTaskOnly(true);
      }
    } catch {
      setError(t('agent-connection-error'));
    } finally {
      setWorking(false);
      setBusy(false);
    }
  };

  return (
    <>
      <div className="km-block">
        <h3>{t('agent-connect')}</h3>
        <p className="km-hint">{t('agent-permissions')}</p>
        {credential ? (
          <div className="km-credential">
            <h3>{credential.name} · {t(credential.taskOnly ? 'agent-scope-tasks' : 'agent-scope-all')}</h3>
            <p className="km-hint">{t('agent-once')}</p>
            <div className="km-row">
              <CopyButton label={t('agent-copy-key')} value={credential.token} primary />
              <CopyButton label={t('agent-copy-config')} value={JSON.stringify({
                mcpServers: { keepmemo: { type: transport === '/mcp' ? 'http' : 'sse', url: endpoint, headers: { Authorization: 'Bearer ' + credential.token } } },
              }, null, 2)} />
              <button type="button" className="km-text-button" onClick={() => {
                setCredential(undefined);
                onReturn?.();
              }}>{t(onReturn ? 'agent-back-to-task' : 'agent-done')}</button>
            </div>
          </div>
        ) : (
          <form className="km-connect" onSubmit={event => { event.preventDefault(); if (name.trim() && connections) update(); }}>
            <input maxLength={64} value={name} onChange={e => setName(e.target.value)} aria-label={t('agent-name')}
              placeholder={t('agent-name')} disabled={working} autoComplete="off" required />
            <div className="km-row">
              <select className="km-kind km-recipient" aria-label={t('agent-scope')} value={taskOnly ? 'tasks' : 'all'}
                onChange={event => setTaskOnly(event.target.value === 'tasks')} disabled={working}>
                <option value="tasks">{t('agent-scope-tasks')}</option>
                <option value="all">{t('agent-scope-all')}</option>
              </select>
              <button type="submit" className="km-action km-primary" disabled={!name.trim() || working || !connections}>
                {t('agent-create')}
              </button>
            </div>
            <p className="km-hint">{t(taskOnly ? 'agent-scope-tasks-hint' : 'agent-scope-all-hint')}</p>
          </form>
        )}
        {(error || failed) && <button type="button" className="km-error" onClick={() => {
          setError('');
          reload();
        }}>{error || t('agent-load-failed')}</button>}
      </div>
      <div className="km-block">
        <h3>{t('agent-setup')}</h3>
        <code className="km-endpoint">{endpoint}</code>
        <div className="km-row">
          <select className="km-kind" aria-label={t('agent-transport')} value={transport} onChange={e => setTransport(e.target.value)}>
            <option value="/mcp">Streamable HTTP</option>
            <option value="/sse">SSE</option>
          </select>
          <CopyButton value={endpoint} label={t('agent-copy-address')} />
        </div>
        {transport === '/mcp' && <details className="km-codex">
          <summary>{t('agent-codex')}</summary>
          <p className="km-hint">{t('agent-codex-help')}</p>
          <pre className="km-endpoint">{codexConfig}</pre>
          <CopyButton value={codexConfig} label={t('agent-copy-template')} />
        </details>}
      </div>
      {!!connections?.length && (
        <div className="km-block">
          <div className="km-row">
            <h3>{t('agent-connected')}</h3>
            <button type="button" className="keepmemo-icon ml-auto" disabled={working} aria-label={t('refresh')} onClick={reload}>
              <Icon icon="fluent:arrow-sync-12-filled" width={18} height={18} />
            </button>
          </div>
          {connections.map(connection => (
            <div key={connection.id} className="km-row km-connection">
              <div>
                <strong>{connection.name} · #{connection.id}</strong>
                <small title={dayjs(connection.createdAt).format('YYYY-MM-DD HH:mm')}>
                  {t(connection.taskOnly ? 'agent-scope-tasks' : 'agent-scope-all')} · {connection.lastUsedAt
                    ? t('agent-last-used', { time: dayjs(connection.lastUsedAt).format('MM/DD HH:mm') })
                    : t('agent-unused')}
                </small>
              </div>
              {revoking === connection.id ? (
                <>
                  <button type="button" disabled={working} onClick={() => setRevoking(undefined)}>{t('cancel')}</button>
                  <button type="button" className="km-action text-danger" disabled={working} onClick={() => update(connection.id)}>
                    {t('agent-confirm-revoke')}
                  </button>
                </>
              ) : (
                <button type="button" className="km-text-button" disabled={working}
                  onClick={() => setRevoking(connection.id)}>{t('agent-revoke')}</button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
