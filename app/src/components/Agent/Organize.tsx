import { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { SendIcon } from '@/components/Common/Icons';
import { api, streamApi } from '@/lib/trpc';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { SourcePicker, Sources, useSources } from './Sources';
import { CopyButton, ResultEditor, type ReviewProps, type ResultType } from './ResultEditor';
import type { useConnections } from './Connections';
import { requestId } from './context';

interface OrganizeProps extends ReviewProps {
  initialIds: number[];
  agents: ReturnType<typeof useConnections>;
  setCustomInstruction: (value: boolean) => void;
  onSend: (id: number) => void;
  connect: () => void;
}

export const Organize = observer(({ initialIds, onSave, setBusy, setDirty, agents, onSend, connect, setCustomInstruction }: OrganizeProps) => {
  const { t } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const [ids, setIds] = useState(initialIds);
  const [picking, setPicking] = useState(!ids.length);
  const [includeTranscripts, setIncludeTranscripts] = useState(false);
  const [includeText, setIncludeText] = useState(false);
  const [task, setTask] = useState(t('agent-prompt-summary'));
  const [type, setType] = useState<ResultType>('note');
  const [result, setResult] = useState('');
  const [generating, setGenerating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [handoffId, setHandoffId] = useState(requestId);
  const saveKey = useRef<{ payload: string; id: string }>();
  const controller = useRef<AbortController>();
  const sources = useSources(ids, includeTranscripts);
  const ready = !!ids.length && sources.ready;
  const locked = !!result.trim() && ids.length > 0;
  const canRun = ready && !!task.trim() && !generating && !saving && !checking;
  const hasModel = !!(blinko.config.value?.mainModelId || blinko.config.value?.hasMainModel);
  const { connections, target, setTarget, failed, reload } = agents;
  const fallback = hasModel ? 'model' : 'copy';
  const recipient = connections?.find(item => String(item.id) === target);
  const invalidTarget = !!target && target !== 'copy' && (target === 'model' ? !hasModel : !recipient);
  const method = invalidTarget ? '' : target ?? fallback;

  useEffect(() => () => {
    controller.current?.abort();
    controller.current = undefined;
  }, []);

  const edit = (value: string) => {
    setResult(value);
    setDirty(!!value.trim());
  };

  const referenceText = JSON.stringify(sources.data?.notes.map(note => ({
    ...note.source, content: note.content, transcripts: note.transcripts, truncated: note.truncated,
  })), null, 2);
  const instructions = t('agent-instructions');
  const contextArgs = JSON.stringify({ noteIds: ids, limit: ids.length, includeTranscripts, maxChars: 20000 });
  const writeArgs = JSON.stringify({ content: t('agent-output-placeholder'), sourceIds: ids, type, requestId: handoffId });
  const handoff = canRun ? [
    task.trim(), instructions,
    includeText ? referenceText : 'getNoteContext(' + contextArgs + ')',
    t('agent-handoff-write') + '\nproposeNote(' + writeArgs + ')',
  ].join('\n\n') : '';

  const verifySources = async () => {
    setChecking(true);
    setBusy(true);
    setError('');
    try {
      const valid = await sources.verify();
      if (!valid) setError(t('agent-source-changed'));
      return valid;
    } finally {
      setChecking(false);
      setBusy(false);
    }
  };

  const send = async () => {
    if (!canRun || !recipient) return;
    setSaving(true);
    setBusy(true);
    setError('');
    try {
      const sent = await api.agentTask.send.mutate({
        connectionId: recipient.id,
        instruction: task.trim(),
        type,
        sourceIds: ids,
        includeTranscripts,
        requestId: handoffId,
      });
      onSend(sent.id);
    } catch {
      setError(t('agent-send-error'));
      reload();
      sources.reload();
    } finally {
      setSaving(false);
      setBusy(false);
    }
  };

  const finishGeneration = () => {
    controller.current = undefined;
    setGenerating(false);
    setBusy(false);
  };

  const stop = () => {
    controller.current?.abort();
    finishGeneration();
  };

  const generate = async () => {
    if (!canRun || controller.current || (result.trim() && !window.confirm(t('agent-replace-result')))) return;
    if (!(await verifySources())) return;
    const request = new AbortController();
    controller.current = request;
    setGenerating(true);
    setBusy(true);
    setError('');
    let output = '';
    try {
      const stream = await streamApi.ai.completions.mutate({
        question: task.trim() + '\n\n' + referenceText,
        conversations: [],
        systemPrompt: instructions,
        withOnline: false,
        withTools: false,
        withRAG: false,
        includeUserName: false,
      }, { signal: request.signal });
      for await (const item of stream) {
        if (request.signal.aborted) break;
        if (item.chunk?.type === 'error') throw new Error('generation');
        if (item.chunk?.type === 'text-delta') {
          output += item.chunk.textDelta;
          edit(output);
        }
      }
      if (!output.trim() && !request.signal.aborted) setError(t('agent-generate-error'));
    } catch {
      if (!request.signal.aborted) setError(t('agent-generate-error'));
    } finally {
      // Some webviews finish a cancelled response only after the next chunk.
      if (controller.current === request) finishGeneration();
    }
  };

  const save = async () => {
    if (!result.trim() || saving || generating || checking || !ready) return;
    const note = { content: result.trim(), type, sourceIds: ids };
    const payload = JSON.stringify(note);
    if (saveKey.current?.payload !== payload) saveKey.current = { payload, id: requestId() };
    setBusy(true);
    setSaving(true);
    setError('');
    try {
      const { noteId } = await api.agentDraft.save.mutate({ ...note, requestId: saveKey.current.id });
      saveKey.current = undefined;
      setHandoffId(requestId());
      edit('');
      onSave(noteId);
    } catch {
      sources.reload();
      setError(t('agent-save-error'));
    } finally {
      setSaving(false);
      setBusy(false);
    }
  };

  const setAction = (key: string) => {
    setCustomInstruction(false);
    setTask(t('agent-prompt-' + key));
    setType(key === 'tasks' ? 'todo' : 'note');
    setHandoffId(requestId());
  };

  return (
    <>
      <fieldset disabled={saving || generating || checking} className="km-block">
        <div className="km-row">
          <h3>{t('agent-sources')} <small>{t('agent-source-limit', { count: ids.length })}</small></h3>
          <button className="km-text-button ml-auto" type="button" aria-expanded={picking}
            onClick={() => setPicking(!picking)} disabled={locked || ids.length >= 8}>
            <Icon icon={picking ? 'tabler:x' : 'tabler:plus'} width={16} height={16} />
            {picking ? t('close') : t('agent-add-source')}
          </button>
        </div>
        <Sources ids={ids} sources={sources} remove={locked ? undefined : id => {
          setIds(ids.filter(value => value !== id));
          setHandoffId(requestId());
          if (ids.length === 1) setPicking(true);
        }} />
        {picking && !locked && <SourcePicker ids={ids} add={id => { setIds([...ids, id]); setHandoffId(requestId()); }}
          close={() => setPicking(false)} />}
        {!!ids.length && (
          <label className="km-check"><input type="checkbox" checked={includeTranscripts} disabled={locked}
            onChange={event => { setIncludeTranscripts(event.target.checked); setHandoffId(requestId()); }} />{t('agent-include-transcripts')}</label>
        )}
      </fieldset>
      {locked && !generating && <p className="km-hint">{t('agent-source-locked')}</p>}
      <fieldset disabled={saving || generating || checking} className="km-block">
        <label htmlFor="agent-task">{t('agent-instruction')}</label>
        <div className="km-row km-task-presets">
          {['summary', 'tasks', 'connections'].map(key => (
            <button key={key} type="button" aria-pressed={task === t('agent-prompt-' + key)} onClick={() => setAction(key)}>
              {t('agent-action-' + key)}
            </button>
          ))}
        </div>
        <textarea id="agent-task" rows={3} maxLength={4000} placeholder={t('agent-custom-task')} value={task}
          onChange={event => {
            setTask(event.target.value);
            setCustomInstruction(!!event.target.value.trim());
            setHandoffId(requestId());
          }} />
      </fieldset>
      <fieldset className="km-block" disabled={saving || generating || checking}>
        <div className="km-row">
          <label htmlFor="agent-recipient">{t('agent-recipient')}</label>
          {!result && <button className="km-text-button ml-auto" type="button" onClick={connect}>
            <Icon icon="tabler:plus" width={16} height={16} />{t('agent-add-connection')}
          </button>}
        </div>
        <div className="km-row">
          <select id="agent-recipient" className="km-kind km-recipient" value={method} disabled={!connections && !failed}
            onChange={event => {
              setTarget(event.target.value);
              setHandoffId(requestId());
              setError('');
            }}>
            {invalidTarget && <option value="" disabled>{t('agent-choose-another')}</option>}
            {connections?.map(agent => (
              <option key={agent.id} value={agent.id}>
                {agent.name}{connections.some(other => other.id !== agent.id && other.name === agent.name) && ' · #' + agent.id}
              </option>
            ))}
            {hasModel && <option value="model">{t('agent-local')}</option>}
            <option value="copy">{t('agent-manual')}</option>
          </select>
          {recipient && <select className="km-kind" aria-label={t('agent-save-kind')} value={type}
            onChange={event => { setType(event.target.value as ResultType); setHandoffId(requestId()); }}>
            <option value="note">{t('note')}</option>
            <option value="todo">{t('todo')}</option>
          </select>}
        </div>
        {failed && <button className="km-error" type="button" onClick={reload}>{t('agent-load-failed')}</button>}
        {recipient && <>
          <p className="km-hint">{t('agent-pull-hint')}</p>
          <button type="button" className="km-action km-primary" disabled={!canRun || !!result.trim()} onClick={send}>
            <SendIcon width={17} height={17} />
            <span>{saving ? t('in-progress') : t('agent-send', { name: recipient.name })}</span>
          </button>
        </>}
        {!connections && !failed && <p className="km-hint">{t('in-progress')}</p>}
        {(connections || failed) && method === 'copy' && <>
          <label className="km-check"><input type="checkbox" checked={includeText}
            onChange={event => setIncludeText(event.target.checked)} />{t('agent-include-text')}</label>
          <p className="km-hint">{includeText ? t('agent-text-hint') : t('agent-mcp-hint')}</p>
          <CopyButton label={t(includeText ? 'agent-copy-with-text' : 'agent-copy-task')}
            value={handoff} beforeCopy={includeText ? verifySources : undefined} primary />
        </>}
        {(connections || failed) && method === 'model' && !generating && (
          <button type="button" className="km-action km-primary" disabled={!canRun} onClick={generate}>
            <Icon icon="tabler:stars" width={16} height={16} />{t('agent-run')}
          </button>
        )}
      </fieldset>
      {generating && (
        <div className="km-row" role="status">{t('agent-generating')}
          <button type="button" className="km-action" onClick={stop}>{t('agent-stop')}</button>
        </div>
      )}
      {error && <p className="km-error" role="alert">{error}</p>}
      {(!recipient || result) && (
        <ResultEditor value={result} onChange={edit} type={type} onType={value => { setType(value); setHandoffId(requestId()); }}
          saving={saving} generating={generating || checking} onSave={save} disabled={!ready || checking} />
      )}
    </>
  );
});
