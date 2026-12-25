import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from 'usehooks-ts';
import { Icon } from '@/components/Common/Iconify/icons';
import dayjs from '@/lib/dayjs';
import { notePreview } from '@/lib/notePreview';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';

type Context = Awaited<ReturnType<typeof api.agentConnection.context.mutate>>;
type Search = Awaited<ReturnType<typeof api.agentConnection.search.mutate>>;

export function useSources(ids: number[], includeTranscripts: boolean) {
  const [data, setData] = useState<Context>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setFailed(false);
    if (ids.length && ids.length <= 8) {
      api.agentConnection.context.mutate({ noteIds: ids, includeTranscripts })
        .then(result => { if (active) setData(result); })
        .catch(() => { if (active) setFailed(true); });
    }
    return () => { active = false; };
  }, [ids, includeTranscripts, retry]);

  const verify = async () => {
    if (!data || data.notes.length !== ids.length) return false;
    try {
      const current = await api.agentConnection.context.mutate({ noteIds: ids, includeTranscripts });
      if (JSON.stringify(current.notes) === JSON.stringify(data.notes)) return true;
      setData(current);
    } catch {
      setData(undefined);
      setFailed(true);
    }
    return false;
  };

  const ready = !ids.length || data?.notes.length === ids.length;
  return { data, failed, ready, verify, reload: () => setRetry(value => value + 1) };
}

export function Sources({ ids, sources, remove }: {
  ids: number[];
  sources: ReturnType<typeof useSources>;
  remove?: (id: number) => void;
}) {
  const { t } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const { data, failed, reload } = sources;
  const findCachedNote = (id: number) => {
    if (blinko.curSelectedNote?.id === id) return blinko.curSelectedNote;
    return blinko.noteList.value?.find(n => n.id === id)
      || blinko.todoList.value?.find(n => n.id === id)
      || blinko.dailyReviewNoteList.value?.find(n => n.id === id);
  };
  return (
    <div className="km-sources">
      {failed && <button className="km-error" onClick={reload}>{t('agent-load-failed')}</button>}
      {ids.length > 8 && <p className="km-error" role="alert">{t('agent-limit')}</p>}
      {ids.map(id => {
        const note = data?.notes.find(item => item.source.noteId === id);
        const cached = !note ? findCachedNote(id) : undefined;
        const title = notePreview(note?.content || note?.transcripts?.[0]?.text || cached?.content || '') || t('no-content');
        return (
          <div key={id} className="km-source">
            {note ? (
              <details>
                <summary>
                  <Icon icon="tabler:chevron-right" width={16} height={16} />
                  <time>{dayjs(note.source.createdAt).format('MM/DD')}</time>
                  <span>{title}</span>
                </summary>
                <div className="km-excerpt">
                  <span>#{id} · {dayjs(note.source.createdAt).format('YYYY-MM-DD HH:mm')}</span>
                  <p>{note.content}</p>
                  {note.transcripts?.map(record => (
                    <p key={record.id}>{t('agent-transcript')} #{record.id}{'\n'}{record.text}</p>
                  ))}
                </div>
              </details>
            ) : cached ? (
              <div className="flex items-center gap-2 min-w-0 flex-1 text-sm">
                {cached.createdAt && <time className="text-xs text-desc shrink-0">{dayjs(cached.createdAt).format('MM/DD')}</time>}
                <span className="truncate">{title}</span>
              </div>
            ) : (
              <span className="text-desc text-sm">{!failed && t(data ? 'agent-unavailable' : 'agent-source-loading')}</span>
            )}
            {remove && (
              <button type="button" className="keepmemo-icon" aria-label={t('agent-remove-source', { id })} onClick={() => remove(id)}>
                <Icon icon="tabler:x" width={15} height={15} />
              </button>
            )}
          </div>
        );
      })}
      {!!data?.unavailableIds.length && <button type="button" className="km-error" onClick={reload}>{t('agent-restore-sources')}</button>}
      {data?.truncated && <p className="km-hint">{t('agent-truncated')}</p>}
    </div>
  );
}

export function SourcePicker({ ids, add, close }: {
  ids: number[];
  add: (id: number) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const focusSearch = useMediaQuery('(hover: hover) and (pointer: fine)');
  const [matches, setMatches] = useState<Search['notes']>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setMatches(undefined);
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.agentConnection.search.mutate({ query });
        if (active) setMatches(result.notes || []);
      } catch {
        if (active) setFailed(true);
      }
    }, query ? 240 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, retry]);

  return (
    <div className="km-picker">
      <input type="search" value={query} autoFocus={focusSearch} maxLength={256} placeholder={t('agent-find-sources')}
        aria-label={t('agent-find-sources')} onChange={event => setQuery(event.target.value)} />
      {failed && <button type="button" className="km-error" onClick={() => setRetry(value => value + 1)}>{t('agent-load-failed')}</button>}
      {!failed && !matches && <p className="km-hint">{t('in-progress')}</p>}
      {matches?.length === 0 && <p className="km-hint">{t('no-matching-notes')}</p>}
      <div className="km-options">
        {matches?.map(note => (
          <button type="button" key={note.id} disabled={ids.includes(note.id) || ids.length >= 8}
            onClick={() => { add(note.id); close(); }}>
            <Icon icon={ids.includes(note.id) ? 'line-md:check-all' : 'tabler:plus'} width={16} height={16} />
            <time>{dayjs(note.createdAt).format('MM/DD')}</time>
            <span>{notePreview(note.summary) || t('no-content')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
