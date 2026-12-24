import { useEffect, useState, type MutableRefObject } from 'react';
import { TRPCClientError } from '@trpc/client';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import dayjs from '@/lib/dayjs';
import { notePreview } from '@/lib/notePreview';
import { Sources, useSources } from './Sources';
import { CopyButton, ResultEditor, type ReviewProps } from './ResultEditor';
import { requestId } from './context';

type Draft = Awaited<ReturnType<typeof api.agentDraft.list.query>>[number];
type Task = Awaited<ReturnType<typeof api.agentTask.list.query>>[number];

export function Drafts({ onSave, setBusy, setDirty, refreshCount, sentId, back }: ReviewProps & {
  refreshCount: () => void;
  back: MutableRefObject<(() => void) | undefined>;
  sentId?: number;
}) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState<Draft[]>();
  const [waiting, setWaiting] = useState<Task[]>([]);
  const [cancelId, setCancelId] = useState<number>();
  const [selected, setSelected] = useState<Draft>();
  const [question, setQuestion] = useState<string>();
  const [questionId, setQuestionId] = useState(requestId);
  const [lastSent, setLastSent] = useState(sentId);
  const [reload, setReload] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [content, setContent] = useState('');
  const [type, setType] = useState<Draft['type']>('note');
  const [empty] = useState<number[]>([]);
  const sources = useSources(selected?.sourceIds ?? empty, !!selected?.task?.includeTranscripts);
  const edited = !!selected && (selected.content !== content || selected.type !== type);
  const dirty = edited || !!question?.trim();
  const previous = selected?.task?.previousReply;

  useEffect(() => { setDirty(dirty); }, [dirty, setDirty]);

  const goBack = () => {
    const inFollowUp = question !== undefined;
    if ((inFollowUp ? question.trim() : edited) && !window.confirm(t('agent-discard-edits'))) return;
    if (inFollowUp) setQuestion(undefined);
    else setSelected(undefined);
    setConflict(false);
    setError('');
    setMessage('');
  };

  useEffect(() => {
    back.current = selected ? goBack : undefined;
    return () => { back.current = undefined; };
  });

  useEffect(() => {
    if (selected || saving) return;
    let active = true;
    let loading = false;
    let timer: number | undefined;
    const load = async () => {
      window.clearTimeout(timer);
      if (loading || document.hidden || !active) return;
      loading = true;
      let interval = 15000;
      try {
        const [items, tasks] = await Promise.all([api.agentDraft.list.query(), api.agentTask.list.query()]);
        if (!active) return;
        if (tasks.length) interval = 3000;
        setDrafts(items);
        setWaiting(tasks);
        setError('');
        refreshCount();
      } catch {
        if (active) setError(t('agent-load-failed'));
      } finally {
        loading = false;
        if (active && !document.hidden) timer = window.setTimeout(load, interval);
      }
    };
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [reload, selected, saving, t, refreshCount]);

  const cancel = async (id: number) => {
    setSaving(true);
    setBusy(true);
    setMessage('');
    try {
      await api.agentTask.cancel.mutate({ id });
      setWaiting(items => items.filter(item => item.id !== id));
      setMessage(t('agent-canceled'));
    } catch {
      setMessage(t('agent-cancel-error'));
    } finally {
      setCancelId(undefined);
      setSaving(false);
      setBusy(false);
    }
  };

  const followUp = async () => {
    if (!selected || saving || !question?.trim() || !sources.ready) return;
    setSaving(true);
    setBusy(true);
    setError('');
    try {
      const sent = await api.agentTask.followUp.mutate({
        draftId: selected.id, instruction: question.trim(), requestId: questionId,
      });
      setLastSent(sent.id);
      setQuestion(undefined);
      setMessage(t('agent-asked'));
      // Keep local edits open. Follow-ups always cite the original reply.
      if (!edited) setSelected(undefined);
    } catch {
      sources.reload();
      setError(t('agent-follow-error'));
    } finally {
      setSaving(false);
      setBusy(false);
    }
  };

  const review = async (accept: boolean) => {
    if (!selected || saving || (!accept && !window.confirm(t('agent-confirm-dismiss')))) return;
    setSaving(true);
    setBusy(true);
    setError('');
    try {
      if (accept) {
        const result = await api.agentDraft.accept.mutate({ id: selected.id, content: content.trim(), type });
        onSave(result.noteId);
      } else {
        await api.agentDraft.dismiss.mutate({ id: selected.id });
        setMessage(t('agent-dismissed'));
      }
      setDrafts(items => items?.filter(item => item.id !== selected.id));
      setSelected(undefined);
      setDirty(false);
    } catch (err) {
      const rejected = err instanceof TRPCClientError && err.data?.code === 'CONFLICT';
      setConflict(rejected);
      if (!rejected) sources.reload();
      setError(t(rejected ? 'agent-review-conflict' : 'agent-review-error'));
    } finally {
      setSaving(false);
      setBusy(false);
    }
  };

  return (
    <div className="km-block">
      <div className="km-row">
        {selected ? (
          <>
            <button type="button" className="km-text-button" disabled={saving} onClick={goBack}>
              <Icon icon="tabler:chevron-left" width={16} height={16} />
              {t(question === undefined ? 'agent-drafts' : 'agent-back-to-reply')}
            </button>
            {selected.task?.connectionId && question === undefined && !conflict && (
              <button type="button" className="km-text-button ml-auto" disabled={saving || !sources.ready}
                onClick={() => { setQuestion(''); setError(''); setMessage(''); }}>
                <Icon icon="tabler:message-circle" width={17} height={17} />
                {t('agent-follow-up')}
              </button>
            )}
          </>
        ) : (
          <>
            <h3>{t('agent-inbox')}</h3>
            <button className="keepmemo-icon ml-auto" type="button" aria-label={t('refresh')} onClick={() => {
              setMessage('');
              setReload(value => value + 1);
            }}>
              <Icon icon="fluent:arrow-sync-12-filled" width={18} height={18} />
            </button>
          </>
        )}
      </div>
      {error && (selected ? <p className="km-error" role="alert">{error}</p> :
        <button className="km-error" type="button" onClick={() => setReload(value => value + 1)}>{error}</button>)}
      {conflict && <CopyButton label={t('agent-copy-edits')} value={content} />}
      {message && <p className="km-hint" role="status">{message}</p>}
      {selected ? (
        <>
          <p className="km-hint">{selected.agentName || 'MCP'} · {dayjs(selected.createdAt).format('YYYY-MM-DD HH:mm')}</p>
          {selected.task && <p className="km-instruction">{selected.task.instruction}</p>}
          {!!selected.sourceIds.length && <Sources ids={selected.sourceIds} sources={sources} />}
          {question === undefined ? (
            <>
              {previous && <PreviousReply content={previous} />}
              <ResultEditor value={content} type={type} onChange={setContent} onType={setType} saving={saving}
                onSave={() => review(true)} disabled={conflict || !sources.ready} onDismiss={() => review(false)} />
            </>
          ) : (
            <>
              <PreviousReply content={selected.content} />
              <label htmlFor="agent-question">{t('agent-ask-again', { name: selected.agentName })}</label>
              <textarea id="agent-question" rows={4} maxLength={4000} autoFocus value={question}
                readOnly={saving} placeholder={t('agent-follow-placeholder')}
                onChange={event => { setQuestion(event.target.value); setQuestionId(requestId()); }} />
              <p className="km-hint">{t('agent-follow-hint', { name: selected.agentName })}</p>
              <button type="button" className="km-action km-primary" onClick={followUp} disabled={saving || !question.trim() || !sources.ready}>
                {saving ? t('in-progress') : t('agent-send-follow-up')}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          {!error && !drafts && <p className="km-hint">{t('in-progress')}</p>}
          {drafts?.length === 0 && <p className="km-hint">{t(waiting.length ? 'agent-no-replies' : 'agent-no-drafts')}</p>}
          {drafts?.map(draft => (
            <button key={draft.id} type="button" className="km-draft" onClick={() => {
              setError('');
              setMessage('');
              setConflict(false);
              setContent(draft.content);
              setType(draft.type);
              setSelected(draft);
            }}>
              <small>{draft.agentName || 'MCP'} · {draft.task?.previousDraftId && t('agent-follow-reply') + ' · '}{t(draft.type)} · {dayjs(draft.createdAt).format('MM/DD HH:mm')}</small>
              <span>{notePreview(draft.content) || t('no-content')}</span>
              {!!draft.sourceIds.length && <small>{t('agent-source-count', { count: draft.sourceIds.length })}</small>}
            </button>
          ))}
          {!!waiting.length && (
            <>
              <h3>{t('agent-waiting')} <small>{waiting.length}</small></h3>
              <p className="km-hint">{t('agent-waiting-help')}</p>
            </>
          )}
          {waiting.map(task => (
            <div className="km-draft km-waiting" key={task.id}>
              <div className="km-row">
                <strong>{task.agentName} · #{task.connectionId}</strong>
                <small>{task.previousDraftId && t('agent-follow-up') + ' · '}{t(task.type)} · {dayjs(task.createdAt).format('MM/DD HH:mm')}</small>
                <small className="km-sent" role="status">{task.firstReadAt
                  ? t('agent-read', { time: dayjs(task.firstReadAt).format('MM/DD HH:mm') })
                  : t(task.id === lastSent ? 'agent-sent' : 'agent-unread')}</small>
              </div>
              <p>{task.instruction}</p>
              <small>{t('agent-source-count', { count: task.sourceIds.length })} {task.includeTranscripts && '· ' + t('agent-include-transcripts')}</small>
              <div className="km-row">
                {cancelId === task.id ? (
                  <>
                    <button type="button" className="km-action" disabled={saving} onClick={() => setCancelId(undefined)}>{t('cancel')}</button>
                    <button type="button" className="km-action text-danger" disabled={saving} onClick={() => cancel(task.id)}>{t('agent-confirm-cancel')}</button>
                  </>
                ) : (
                  <>
                    <CopyButton value={t('agent-reminder', { id: task.id })} label={t('agent-copy-reminder')} disabled={saving} />
                    <button type="button" className="km-text-button ml-auto" disabled={saving} onClick={() => setCancelId(task.id)}>{t('agent-cancel-task')}</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function PreviousReply({ content }: { content: string }) {
  const { t } = useTranslation();
  return (
    <details className="km-previous">
      <summary>{t('agent-previous-reply')}</summary>
      <div className="km-excerpt"><p>{content}</p></div>
    </details>
  );
}
