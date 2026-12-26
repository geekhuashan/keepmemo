import React, { useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { NoteType } from '@shared/lib/types';
import { ShowAudioDialog } from '@/components/Common/AudioDialog';
import axiosInstance from '@/lib/axios';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';

interface PendingUpload {
  id: string;
  name: string;
  size: number;
  type: string;
  uploading: boolean;
  uploadPath?: string;
}

export const MobileFlomoComposer = observer(() => {
  const { t } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const path = searchParams.get('path');

  const isVisible =
    pathname === '/' &&
    path !== 'trash' &&
    path !== 'archived' &&
    !blinko.isMultiSelectMode &&
    !blinko.editingNoteId &&
    !blinko.fullscreenEditorNoteId;

  const [text, setText] = useState<string>(() => blinko.createContentStorage.value?.content || '');
  const [focused, setFocused] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [files, setFiles] = useState<PendingUpload[]>([]);
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    blinko.noteContent = text;
    try {
      blinko.createContentStorage.save({ content: text });
    } catch {
      // ignore storage quota errors
    }
  }, [text, blinko]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!dockRef.current) return;
      if (!dockRef.current.contains(e.target as Node)) {
        setFocused(false);
        setShowTags(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const allPathTags: string[] = useMemo(() => {
    const raw = blinko.tagList.value?.pathTags || [];
    return raw.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
  }, [blinko.tagList.value?.pathTags]);

  const activeHashPrefix = useMemo(() => {
    const match = text.match(/(?:^|\s)#([^\s#]*)$/);
    return match ? match[1] : null;
  }, [text]);

  const suggestedTags = useMemo(() => {
    if (activeHashPrefix !== null) {
      const q = activeHashPrefix.toLowerCase();
      return allPathTags.filter(tag => tag.toLowerCase().includes(q)).slice(0, 16);
    }
    return allPathTags.slice(0, 16);
  }, [allPathTags, activeHashPrefix]);

  if (!isVisible) return null;

  const uploadSingleFile = async (file: File) => {
    const tempId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry: PendingUpload = {
      id: tempId,
      name: file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
      uploading: true,
    };
    setFiles(prev => [...prev, entry]);

    try {
      const formData = new FormData();
      formData.append('file', file);
      if ((file as any).isUserVoiceRecording) {
        formData.append('isUserVoiceRecording', 'true');
      }
      if ((file as any).audioDuration) {
        formData.append('audioDuration', String((file as any).audioDuration));
      }
      if ((file as any).audioDurationSeconds) {
        formData.append('audioDurationSeconds', String((file as any).audioDurationSeconds));
      }

      const res = await axiosInstance.post(getBlinkoEndpoint('/api/file/upload'), formData);
      const data = res.data || {};
      const uploadedPath = data.filePath || data.path;
      if (!uploadedPath) throw new Error('Upload failed');

      setFiles(prev =>
        prev.map(item =>
          item.id === tempId
            ? {
                ...item,
                name: data.fileName || item.name,
                type: data.type || item.type,
                uploading: false,
                uploadPath: uploadedPath,
              }
            : item
        )
      );
    } catch {
      RootStore.Get(ToastPlugin).error(t('operation-failed'));
      setFiles(prev => prev.filter(item => item.id !== tempId));
    }
  };

  const insertAtCursor = (snippet: string, cursorBackOffset = 0) => {
    const el = textareaRef.current;
    if (!el) {
      setText(prev => prev + snippet);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, start) + snippet + text.slice(end);
    setText(next);
    setFocused(true);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length - cursorBackOffset;
      el.setSelectionRange(pos, pos);
    });
  };

  const applyTagPill = (tagPath: string) => {
    if (activeHashPrefix !== null) {
      const replaced = text.replace(/(^|\s)#([^\s#]*)$/, `$1#${tagPath} `);
      setText(replaced);
    } else {
      const prefix = text && !text.endsWith(' ') && !text.endsWith('\n') ? ' ' : '';
      insertAtCursor(`${prefix}#${tagPath} `);
    }
    setShowTags(false);
    textareaRef.current?.focus();
  };

  const isUploading = files.some(f => f.uploading);
  const readyAttachments = files.filter(f => Boolean(f.uploadPath));
  const canSend = !sending && !isUploading && (Boolean(text.trim()) || readyAttachments.length > 0);
  const showTools = focused || showTags || Boolean(text.trim()) || files.length > 0;

  const handleSubmit = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const saved = await blinko.upsertNote.call({
        type: NoteType.BLINKO,
        content: text,
        refresh: true,
        clearEditorOnCreate: true,
        //@ts-ignore
        attachments: readyAttachments.map(item => ({
          name: item.name,
          path: item.uploadPath!,
          size: item.size,
          type: item.type,
        })),
      });
      if (saved?.id) {
        setText('');
        setFiles([]);
        setShowTags(false);
        setFocused(false);
        blinko.createContentStorage.clear();
        textareaRef.current?.blur();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div ref={dockRef} className="keepmemo-wechat-dock" role="region" aria-label={t('write-memo')}>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.txt,.md"
        className="hidden"
        onChange={e => {
          const picked = Array.from(e.target.files || []);
          picked.forEach(file => void uploadSingleFile(file));
          e.target.value = '';
        }}
      />

      {files.length > 0 && (
        <div className="keepmemo-wechat-attachments">
          {files.map(item => (
            <div key={item.id} className="keepmemo-wechat-chip">
              <Icon
                icon={
                  item.uploading
                    ? 'svg-spinners:180-ring-with-bg'
                    : item.type.startsWith('audio/')
                    ? 'tabler:microphone'
                    : 'tabler:paperclip'
                }
                width={14}
                height={14}
                className="text-primary shrink-0"
              />
              <span>{item.name}</span>
              <button
                type="button"
                aria-label={t('delete')}
                onClick={() => setFiles(prev => prev.filter(f => f.id !== item.id))}
                className="text-desc hover:text-foreground"
              >
                <Icon icon="tabler:x" width={14} height={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {(showTags || activeHashPrefix !== null) && suggestedTags.length > 0 && (
        <div className="keepmemo-tag-pills">
          {suggestedTags.map(tag => (
            <button
              key={tag}
              type="button"
              className="keepmemo-tag-pill"
              onMouseDown={e => e.preventDefault()}
              onClick={() => applyTagPill(tag)}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      <div className="keepmemo-wechat-row">
        <button
          type="button"
          className="keepmemo-wechat-mic"
          aria-label={t('recording')}
          title={t('recording')}
          onClick={() => {
            ShowAudioDialog(file => {
              setFocused(true);
              void uploadSingleFile(file);
            });
          }}
        >
          <Icon icon="tabler:microphone" width={20} height={20} />
        </button>

        <div className="keepmemo-wechat-input-wrap">
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onFocus={() => setFocused(true)}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                void handleSubmit();
              }
            }}
            placeholder={t('capture-placeholder', '现在的想法是...')}
            aria-label={t('capture-placeholder', '现在的想法是...')}
            className="keepmemo-wechat-textarea"
          />
        </div>

        <button
          type="button"
          disabled={!canSend}
          onClick={() => void handleSubmit()}
          aria-label={t('save')}
          className="keepmemo-wechat-send"
        >
          {sending || isUploading ? (
            <Icon icon="eos-icons:three-dots-loading" width={20} height={20} />
          ) : (
            <Icon icon="tabler:send-2" width={19} height={19} />
          )}
        </button>
      </div>

      {showTools && (
        <div className="keepmemo-wechat-tools">
          <button
            type="button"
            className="keepmemo-wechat-tool-btn"
            aria-pressed={showTags}
            aria-label={t('tags')}
            onMouseDown={e => e.preventDefault()}
            onClick={() => setShowTags(v => !v)}
          >
            <Icon icon="tabler:hash" width={19} height={19} />
          </button>
          <button
            type="button"
            className="keepmemo-wechat-tool-btn"
            aria-label={t('upload-file')}
            onMouseDown={e => e.preventDefault()}
            onClick={() => fileInputRef.current?.click()}
          >
            <Icon icon="tabler:photo" width={19} height={19} />
          </button>
          <button
            type="button"
            className="keepmemo-wechat-tool-btn"
            aria-label="List"
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              const prefix = text && !text.endsWith('\n') ? '\n- ' : '- ';
              insertAtCursor(prefix);
            }}
          >
            <Icon icon="tabler:list" width={19} height={19} />
          </button>
          <button
            type="button"
            className="keepmemo-wechat-tool-btn"
            aria-label={t('todo')}
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              const prefix = text && !text.endsWith('\n') ? '\n- [ ] ' : '- [ ] ';
              insertAtCursor(prefix);
            }}
          >
            <Icon icon="tabler:checkbox" width={19} height={19} />
          </button>
          <button
            type="button"
            className="keepmemo-wechat-tool-btn"
            aria-label="Bold"
            onMouseDown={e => e.preventDefault()}
            onClick={() => insertAtCursor('****', 2)}
          >
            <Icon icon="tabler:bold" width={18} height={18} />
          </button>
        </div>
      )}
    </div>
  );
});
