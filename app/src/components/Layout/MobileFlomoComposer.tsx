import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, ModalContent } from '@heroui/react';
import { flushSync } from 'react-dom';
import { eventBus } from '@/lib/event';
import { useHistoryBack } from '@/lib/hooks';
import { observer } from 'mobx-react-lite';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { NoteType } from '@shared/lib/types';
import { MyAudioRecorder } from '@/components/Common/AudioDialog';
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
  const [recording, setRecording] = useState(false);
  const open = focused || recording;
  const [showTags, setShowTags] = useState(false);
  const [files, setFiles] = useState<PendingUpload[]>([]);
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const holdTimer = useRef<number>();
  const held = useRef(false);
  const cancelHold = () => window.clearTimeout(holdTimer.current);

  const closeComposer = () => {
    setRecording(false);
    setFocused(false);
    setShowTags(false);
  };
  const openComposer = () => {
    // Focus within the tap event so iOS opens the keyboard immediately.
    flushSync(() => setFocused(true));
    textareaRef.current?.focus({ preventScroll: true });
  };
  useHistoryBack({ state: open && isVisible, onStateChange: closeComposer, historyState: 'quickCapture' });
  useEffect(() => {
    if (!isVisible) {
      closeComposer();
      return;
    }
    eventBus.on('composer:focus', openComposer);
    return () => {
      cancelHold();
      eventBus.off('composer:focus', openComposer);
    };
  }, [isVisible]);

  useEffect(() => {
    blinko.noteContent = text;
    try {
      blinko.createContentStorage.save({ content: text });
    } catch {
      // ignore storage quota errors
    }
  }, [text, blinko]);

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
  const record = () => {
    textareaRef.current?.blur();
    setRecording(true);
  };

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

  const draft = text.trim() || files.map(file => file.name).join(', ');
  const tools = [
    { icon: 'hash', label: t('tags'), action: () => {
      if (allPathTags.length) setShowTags(v => !v);
      else insertAtCursor('#');
    } },
    { icon: 'photo', label: t('upload-file'), action: () => fileInputRef.current?.click() },
    { icon: 'bold', label: t('bold'), action: () => {
      const el = textareaRef.current;
      const selection = el ? text.slice(el.selectionStart, el.selectionEnd) : '';
      insertAtCursor('**' + selection + '**', selection ? 0 : 2);
    } },
    { icon: 'list', label: t('list'), action: () => insertAtCursor(text && !text.endsWith('\n') ? '\n- ' : '- ') },
    { icon: 'checkbox', label: t('todo'), action: () => insertAtCursor(text && !text.endsWith('\n') ? '\n- [ ] ' : '- [ ] ') },
  ];

  return (
    <>
      <div className="keepmemo-capture-bar" role="region" aria-label={t('write-memo')}>
        <button type="button" className="keepmemo-capture-start"
          aria-label={t('write-memo')}
          onContextMenu={event => event.preventDefault()}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            held.current = false;
            cancelHold();
            holdTimer.current = window.setTimeout(() => {
              held.current = true;
              record();
            }, 500);
          }}
          onPointerUp={cancelHold} onPointerLeave={cancelHold} onPointerCancel={cancelHold}
          onClick={event => {
            if (!held.current || event.detail === 0) openComposer();
            held.current = false;
          }}>
          <Icon icon="tabler:plus" width={22} />
          <span className="truncate">{draft || t('memo-capture-hint')}</span>
        </button>
        <button type="button" aria-label={t('recording')} onClick={record}>
          <Icon icon="tabler:microphone" width={22} />
        </button>
      </div>
      <Modal isOpen={open} isDismissable={!recording} placement="bottom" onClose={closeComposer} hideCloseButton
        classNames={{ wrapper: 'keepmemo-capture-wrapper', backdrop: 'keepmemo-capture-backdrop' }}>
        {recording ? (
          <ModalContent className="keepmemo-voice-sheet" aria-label={t('recording')}>
            <MyAudioRecorder onCancel={() => setRecording(false)} onComplete={file => {
              setRecording(false);
              setFocused(true);
              void uploadSingleFile(file);
            }} />
          </ModalContent>
        ) : (
          <ModalContent className="keepmemo-capture-sheet" aria-label={t('write-memo')}>
            <button type="button" className="keepmemo-sheet-grip" onClick={closeComposer} aria-label={t('collapse')} />
            <textarea
              ref={textareaRef}
              autoFocus
              readOnly={sending}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  if (!e.nativeEvent.isComposing && e.keyCode !== 229) void handleSubmit();
                }
              }}
              placeholder={t('capture-placeholder')}
              aria-label={t('capture-placeholder')}
            />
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
              <div className="keepmemo-capture-attachments">
                {files.map(item => (
                  <div key={item.id} className="keepmemo-capture-chip">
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
                      disabled={sending}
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
                    disabled={sending}
                    className="keepmemo-tag-pill"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => applyTagPill(tag)}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}

            <div className="keepmemo-capture-tools" onMouseDown={e => e.preventDefault()}>
              {tools.map(({ icon, label, action }) => (
                <button key={icon} type="button" disabled={sending} aria-label={label} onClick={action}
                  aria-pressed={icon === 'hash' ? showTags : undefined}>
                  <Icon icon={'tabler:' + icon} width={21} height={21} />
                </button>
              ))}
              <button type="button" className="keepmemo-capture-mic" disabled={sending} aria-label={t('recording')} onClick={record}>
                <Icon icon="tabler:microphone" width={20} />
              </button>
              <button type="button" className="keepmemo-capture-send" disabled={!canSend}
                onClick={() => void handleSubmit()} aria-label={t('save')}>
                <Icon icon={sending || isUploading ? 'eos-icons:three-dots-loading' : 'tabler:send-2'} width={21} />
              </button>
            </div>
          </ModalContent>
        )}
      </Modal>
    </>
  );
});
