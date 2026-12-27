import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Textarea } from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { type Attachment } from '@shared/lib/types';
import { useTranslation } from 'react-i18next';

type TranscriptionRecord = {
  id: number;
  status: string;
  rawText: string;
  editedText: string;
  model: string;
  error: string | null;
};

interface NoteTranscriptionPanelProps {
  noteId?: number;
  noteContent: string;
  attachments?: Attachment[];
  isShareMode?: boolean;
  onNoteContentChange?: (content: string) => void;
}

const isAudioAttachment = (attachment: Attachment) => {
  const type = attachment.type?.toLowerCase() || '';
  const name = attachment.name?.toLowerCase() || '';
  return type.startsWith('audio/') || /my_recording_.*\.mp4$/i.test(name) || /\.(mp3|wav|m4a|aac|ogg|webm|flac|opus)$/i.test(name);
};

const getStatusLabel = (status: string, t: (key: string, fallback: string) => string) => {
  if (status === 'completed') return t('transcription-completed', '已完成');
  if (status === 'failed') return t('transcription-failed', '失败');
  if (status === 'processing') return t('transcription-processing', '转录中');
  return t('transcription-pending', '等待处理');
};

export const NoteTranscriptionPanel = ({
  noteId,
  noteContent,
  attachments = [],
  isShareMode = false,
  onNoteContentChange,
}: NoteTranscriptionPanelProps) => {
  const { t } = useTranslation();
  const [records, setRecords] = useState<TranscriptionRecord[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [insertingId, setInsertingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const hadPendingRef = useRef(false);
  const emptyPollAttemptsRef = useRef(0);
  const hasAudio = useMemo(() => attachments.some(isAudioAttachment), [attachments]);
  const hasPendingRecord = records.some(record => record.status === 'pending' || record.status === 'processing');

  const syncLatestNoteContent = async () => {
    if (!noteId || !onNoteContentChange) return;
    for (const delayMs of [250, 900]) {
      await new Promise(resolve => window.setTimeout(resolve, delayMs));
      try {
        const latest = await api.notes.detail.mutate({ id: noteId });
        if (latest && typeof latest.content === 'string' && latest.content !== noteContent) {
          onNoteContentChange(latest.content);
          return;
        }
      } catch {
        // ignore transient detail fetch errors
      }
    }
  };

  const loadRecords = async (forceRefreshId?: number) => {
    if (!noteId || !hasAudio || isShareMode) return;
    setLoading(true);
    try {
      const result = (await api.notes.transcriptions.query({ noteId })) as TranscriptionRecord[];
      setRecords(result);
      setDrafts(previous => {
        const next = { ...previous };
        for (const record of result) {
          const serverText = record.editedText || record.rawText || '';
          if (
            forceRefreshId === record.id ||
            next[record.id] === undefined ||
            (!next[record.id]?.trim() && Boolean(serverText.trim()))
          ) {
            next[record.id] = serverText;
          }
        }
        return next;
      });
      setError(null);

      const stillPending = result.some(r => r.status === 'pending' || r.status === 'processing');
      if (stillPending) {
        hadPendingRef.current = true;
      } else if (hadPendingRef.current && result.some(r => r.status === 'completed')) {
        hadPendingRef.current = false;
        void syncLatestNoteContent();
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    hadPendingRef.current = false;
    emptyPollAttemptsRef.current = 0;
    void loadRecords();
  }, [noteId, hasAudio, isShareMode]);

  useEffect(() => {
    if (hasPendingRecord) {
      setIsExpanded(true);
      const interval = window.setInterval(() => {
        void loadRecords();
      }, 2500);
      return () => window.clearInterval(interval);
    }

    if (hasAudio && !isShareMode && records.length === 0 && !noteContent.trim() && emptyPollAttemptsRef.current < 4) {
      const timer = window.setTimeout(() => {
        emptyPollAttemptsRef.current += 1;
        void loadRecords();
      }, 1800);
      return () => window.clearTimeout(timer);
    }
  }, [records, hasPendingRecord, noteId, hasAudio, isShareMode, noteContent]);

  if (!noteId || !hasAudio || isShareMode) return null;

  const saveRecord = async (record: TranscriptionRecord) => {
    setSavingId(record.id);
    try {
      await api.notes.updateTranscription.mutate({
        id: record.id,
        editedText: drafts[record.id] ?? '',
      });
      await loadRecords(record.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSavingId(null);
    }
  };

  const retryRecord = async (record: TranscriptionRecord) => {
    setRetryingId(record.id);
    try {
      await api.notes.retryTranscription.mutate({ id: record.id });
      await loadRecords(record.id);
      void syncLatestNoteContent();
    } catch (retryError) {
      setError(retryError instanceof Error ? retryError.message : String(retryError));
    } finally {
      setRetryingId(null);
    }
  };

  const insertRecord = async (record: TranscriptionRecord) => {
    const text = (drafts[record.id] ?? record.editedText ?? record.rawText).trim();
    if (!text) return;

    setInsertingId(record.id);
    try {
      const nextContent = noteContent.trim()
        ? `${noteContent.trim()}\n\n${text}`
        : text;

      await api.notes.upsert.mutate({
        id: noteId,
        content: nextContent,
        attachments: attachments.map(attachment => ({
          name: attachment.name,
          path: attachment.path,
          size: Number(attachment.size) || 0,
          type: attachment.type,
        })),
      });
      onNoteContentChange?.(nextContent);
    } catch (insertError) {
      setError(insertError instanceof Error ? insertError.message : String(insertError));
    } finally {
      setInsertingId(null);
    }
  };

  return (
    <section className="keepmemo-transcription-panel mt-3 rounded-xl border border-divider bg-secondbackground/60 p-3">
      <button
        type="button"
        className="keepmemo-transcription-toggle mb-0 flex w-full items-center gap-2 text-sm font-medium"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded(value => !value)}
      >
        <Icon icon="tabler:microphone" width={18} height={18} className="text-primary" />
        <span>{t('voice-transcription', '语音转录')}</span>
        {records.length > 0 && <span className="keepmemo-transcription-count">{records.length}</span>}
        <span className="keepmemo-transcription-action">
          {isExpanded ? t('collapse', '收起') : t('view', '查看')}
        </span>
        {loading && <Icon icon="svg-spinners:180-ring-with-bg" width={16} height={16} className="ml-auto" />}
        {!loading && <Icon icon={isExpanded ? 'mdi:chevron-up' : 'mdi:chevron-down'} width={18} height={18} className="ml-auto" />}
      </button>

      {error && (
        <div className="mb-2 rounded-md bg-danger-50 px-2 py-1 text-xs text-danger">
          {error}
        </div>
      )}

      {isExpanded && records.length === 0 && !loading && (
        <div className="text-xs text-foreground-500">
          {t('transcription-not-ready', '转录任务尚未生成，配置语音模型后可重试。')}
        </div>
      )}

      {isExpanded && <div className="mt-3 flex flex-col gap-3">
        {records.map(record => {
          const text = drafts[record.id] ?? record.editedText ?? record.rawText;
          const canEditText = record.status === 'completed' || Boolean(text);
          const alreadyMatchingBody = Boolean(text.trim()) && noteContent.trim() === text.trim();

          return (
            <div key={record.id} className="keepmemo-transcription-record rounded-lg border border-divider bg-background p-3">
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-foreground-500">
                <span>{getStatusLabel(record.status, t)}</span>
                {record.model && <span className="truncate">{record.model}</span>}
              </div>

              {canEditText && (
                <Textarea
                  aria-label={t('transcription-content', '转录内容')}
                  minRows={3}
                  value={text}
                  onValueChange={value => setDrafts(previous => ({ ...previous, [record.id]: value }))}
                  classNames={{ input: 'text-sm' }}
                />
              )}

              {record.error && <div className="mt-2 text-xs text-danger">{record.error}</div>}

              <div className="mt-2 flex flex-wrap gap-2">
                {canEditText && (
                  <Button
                    size="sm"
                    variant="flat"
                    onPress={() => void saveRecord(record)}
                    isLoading={savingId === record.id}
                  >
                    {t('save', '保存')}
                  </Button>
                )}
                {text.trim() && !alreadyMatchingBody && (
                  <Button
                    size="sm"
                    color="primary"
                    variant="flat"
                    onPress={() => void insertRecord(record)}
                    isLoading={insertingId === record.id}
                  >
                    {t('insert-transcription', '插入笔记')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="light"
                  onPress={() => void retryRecord(record)}
                  isLoading={retryingId === record.id}
                >
                  {t('retry', '重试')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>}
    </section>
  );
};
