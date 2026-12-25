import { RootStore } from '@/store';
import { PromiseState } from '@/store/standard/PromiseState';
import { helper } from '@/lib/helper';
import { FileType, OnSendContentType } from './type';
import { BlinkoStore } from '@/store/blinkoStore';
import { api } from '@/lib/trpc';
import { AiStore } from '@/store/aiStore';
import { getEditorElements, type ViewMode } from './editorUtils';
import { makeAutoObservable } from 'mobx';
import Vditor from 'vditor';
import { showTipsDialog } from '../TipsDialog';
import i18n from '@/lib/i18n';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { Button } from '@heroui/react';
import axios from 'axios';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { NoteType } from '@shared/lib/types';
import { eventBus } from '@/lib/event';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import axiosInstance from '@/lib/axios';

export class EditorStore {
  files: FileType[] = []
  lastRange: Range | null = null
  lastStartOffset: number = 0
  lastEndOffset: number = 0
  lastRangeText: string = ''
  lastRect: DOMRect | null = null
  private _viewMode: ViewMode = (() => {
    try {
      const saved = localStorage.getItem('blinko-editor-view-mode');
      return (saved as ViewMode) || "ir";
    } catch {
      return "ir";
    }
  })()

  get viewMode(): ViewMode {
    return this._viewMode;
  }

  set viewMode(mode: ViewMode) {
    this._viewMode = mode;
    try {
      localStorage.setItem('blinko-editor-view-mode', mode);
    } catch (error) {
      console.warn('Failed to save editor view mode to localStorage:', error);
    }
  }
  lastSelection: Selection | null = null
  vditor: Vditor | null = null
  domId: string = 'vditor-edit'
  isReady: boolean = false
  draftText: string = ''
  fallbackTextarea: HTMLTextAreaElement | null = null
  onChange: ((markdown: string) => void) | null = null
  mode: 'edit' | 'create' | 'comment' = 'edit'
  references: number[] = []
  referenceBaselineIds?: number[];
  isShowSearch: boolean = false
  onSend!: (args: OnSendContentType) => Promise<void | boolean>
  sending = false;
  isFullscreen: boolean = false;
  noteType!: NoteType;
  currentTagLabel: string = ''
  metadata: any = {};

  get showIsEditText() {
    if (this.mode == 'edit') {
      try {
        const local = this.blinko.editContentStorage.list?.find(i => Number(i.id) == Number(this.blinko.curSelectedNote?.id))
        if (local && local?.content?.length > 0) {
          return true
        } else {
          return false
        }
      } catch (error) {
        return false
      }
    }
    return false
  }

  reuseServerContent = () => {
    if (this.mode == 'edit') {
      const local = this.blinko.editContentStorage.list?.find(i => Number(i.id) == Number(this.blinko.curSelectedNote!.id))
      if (local) {
        this.vditor?.setValue(local.content)
      }
    }
  }

  get canSend() {
    const text = this.isReady && this.vditor ? (this.vditor.getValue() ?? this.draftText) : this.draftText;
    return this.files?.every(i => !i?.uploadPromise?.loading?.value) && ((this.files?.length ?? 0) > 0 || text.trim() !== '')
  }

  setFallbackText = (value: string) => {
    this.draftText = value;
    this.onChange?.(value);
  }

  get blinko() {
    return RootStore.Get(BlinkoStore)
  }

  handleIOSFocus() {
    try {
      if (helper.env.isIOS() && this.mode == 'edit') {
        this.focus()
      }
    } catch (error) { }
  }

  updateFileOrder = (newFiles: FileType[]) => {
    this.files = newFiles;
  }

  insertMarkdown = (text) => {
    if (this.isReady && this.vditor) {
      this.vditor.insertValue(text)
      const val = this.vditor.getValue() ?? ''
      this.draftText = val
      this.onChange?.(val)
    } else {
      const el = this.fallbackTextarea;
      if (el) {
        const start = el.selectionStart ?? this.draftText.length;
        const end = el.selectionEnd ?? this.draftText.length;
        const next = this.draftText.slice(0, start) + text + this.draftText.slice(end);
        this.setFallbackText(next);
        requestAnimationFrame(() => {
          el.focus();
          const pos = start + text.length;
          el.setSelectionRange(pos, pos);
        });
        return;
      }
      this.setFallbackText(this.draftText + text);
    }
    this.focus()
  }

  replaceMarkdown = (text) => {
    this.draftText = text ?? ''
    if (this.isReady && this.vditor) {
      this.vditor.setValue(this.draftText)
      this.onChange?.(this.vditor.getValue() ?? '')
    } else {
      this.onChange?.(this.draftText)
    }
    this.focus()
  }

  getEditorRange = (vditor: IVditor) => {
    let range: Range;
    const element = vditor[vditor.currentMode]!.element;
    if (getSelection()!.rangeCount > 0) {
      range = getSelection()!.getRangeAt(0);
      if (element.isEqualNode(range.startContainer) || element.contains(range.startContainer)) {
        return range;
      }
    }
    if (vditor[vditor.currentMode]!.range) {
      return vditor[vditor.currentMode]!.range;
    }
    element.focus();
    range = element.ownerDocument.createRange();
    range.setStart(element, 0);
    range.collapse(true);
    return range;
  };


  focus = () => {
    if (!this.isReady || !this.vditor) {
      if (this.fallbackTextarea) {
        this.fallbackTextarea.focus();
        const len = this.fallbackTextarea.value.length;
        this.fallbackTextarea.setSelectionRange(len, len);
      }
      return;
    }
    this.vditor?.focus();
    const editorElement = getEditorElements(this.viewMode, this.vditor!)
    try {
      const range = document.createRange()
      const selection = window.getSelection()
      const walker = document.createTreeWalker(
        editorElement!,
        NodeFilter.SHOW_TEXT,
        null
      )
      let lastNode: any = null
      while (walker.nextNode()) {
        lastNode = walker.currentNode
      }
      if (lastNode) {
        range.setStart(lastNode, lastNode?.length)
        range.setEnd(lastNode, lastNode?.length)
        selection?.removeAllRanges()
        selection?.addRange(range)
        editorElement!.focus()
      }
    } catch (error) {
    }
  }

  clearMarkdown = () => {
    this.draftText = ''
    this.vditor?.setValue('')
    this.onChange?.('')
    this.focus()
  }


  // Get audio duration from file
  getAudioDuration = (file: File): Promise<{ duration: string, durationSeconds: number } | null> => {
    return new Promise((resolve) => {
      if (!file.type.startsWith('audio/')) {
        resolve(null);
        return;
      }

      const audio = new Audio();
      const url = URL.createObjectURL(file);

      audio.addEventListener('loadedmetadata', () => {
        const durationSeconds = Math.floor(audio.duration);
        const minutes = Math.floor(durationSeconds / 60).toString().padStart(2, '0');
        const seconds = Math.floor(durationSeconds % 60).toString().padStart(2, '0');
        const duration = `${minutes}:${seconds}`;

        URL.revokeObjectURL(url);
        resolve({ duration, durationSeconds });
      });

      audio.addEventListener('error', () => {
        URL.revokeObjectURL(url);
        resolve(null);
      });

      audio.src = url;
    });
  }

  uploadFiles = async (acceptedFiles) => {
    const uploadFileType = {}

    const _acceptedFiles = await Promise.all(acceptedFiles.map(async file => {
      const extension = helper.getFileExtension(file.name)
      const previewType = helper.getFileType(file.type, file.name)
      const isUserVoiceRecording = file.isUserVoiceRecording || false
      const isAudioFile = file.type.startsWith('audio/')

      // Get audio duration - either from file properties (user recordings) or by analyzing the file
      let audioDuration = file.audioDuration || null
      let audioDurationSeconds = file.audioDurationSeconds || null

      if (isAudioFile && !audioDuration) {
        const durationInfo = await this.getAudioDuration(file)
        if (durationInfo) {
          audioDuration = durationInfo.duration
          audioDurationSeconds = durationInfo.durationSeconds
        }
      }

      return {
        name: file.name,
        size: file.size,
        previewType,
        extension: extension ?? '',
        preview: URL.createObjectURL(file),
        isUserVoiceRecording,
        audioDuration,
        audioDurationSeconds,
        isAudioFile,
        uploadPromise: new PromiseState({
          function: async () => {
            const formData = new FormData();
            formData.append('file', file)

            // Add metadata for user voice recordings
            if (isUserVoiceRecording) {
              formData.append('isUserVoiceRecording', 'true')
            }

            // Add audio duration for all audio files
            if (audioDuration) {
              formData.append('audioDuration', audioDuration)
            }
            if (audioDurationSeconds) {
              formData.append('audioDurationSeconds', audioDurationSeconds.toString())
            }

            const { onUploadProgress } = RootStore.Get(ToastPlugin)
              .setSizeThreshold(40)
              .uploadProgress(file);

            const response = await axiosInstance.post(getBlinkoEndpoint('/api/file/upload'), formData, {
              onUploadProgress
            });
            const data = response.data;
            if (data.fileName) {
              const fileIndex = this.files.findIndex(f => f.name === file.name);
              if (fileIndex !== -1) {
                this.files[fileIndex]!.name = data.fileName;
              }
            }

            if (data.filePath) {
              uploadFileType[file.name] = data.type
              return data.filePath
            }
          }
        }),
        type: file.type
      }
    }))
    this.files.push(..._acceptedFiles)
    await Promise.all(_acceptedFiles.map(i => i.uploadPromise.call()))
    if (this.mode == 'create') {
      _acceptedFiles.map(i => ({
        name: i.name,
        path: i.uploadPromise.value,
        type: uploadFileType?.[i.name],
        size: i.size
      })).map(t => {
        RootStore.Get(BlinkoStore).createAttachmentsStorage.push(t)
      })
    } else {
      _acceptedFiles.map(i => ({
        name: i.name,
        path: i.uploadPromise.value,
        type: uploadFileType?.[i.name],
        size: i.size,
        id: this.blinko.curSelectedNote?.id!
      })).map(t => {
        RootStore.Get(BlinkoStore).editAttachmentsStorage.push(t)
      })
    }
  }

  handlePasteFile = ({ fileName, filePath, type, size }: { fileName: string, filePath: string, type: string, size: number }) => {
    const extension = helper.getFileExtension(fileName)
    const previewType = helper.getFileType(type, fileName)
    showTipsDialog({
      title: i18n.t('insert-attachment-or-note'),
      content: i18n.t('paste-to-note-or-attachment'),
      buttonSlot: <>
        <Button variant='flat' className="ml-auto" color='default'
          onPress={e => {
            if (type.includes('image')) {
              this.vditor?.insertValue(`![${fileName}](${filePath})`)
            } else {
              this.vditor?.insertValue(`[${fileName}](${filePath})`)
            }
            RootStore.Get(DialogStandaloneStore).close()
          }}>{i18n.t('context')}</Button>
        <Button color='primary' onPress={async e => {
          const _file = {
            name: fileName,
            size,
            previewType: previewType,
            extension: extension ?? '',
            preview: filePath,
            uploadPromise: new PromiseState({
              function: async () => {
                return filePath
              }
            }),
            type: type
          }
          await _file.uploadPromise.call()
          this.files.push(_file)
          RootStore.Get(DialogStandaloneStore).close()
        }}>{i18n.t('attachment')}</Button>
      </>
    })
  }

  // ************************************* reference logic  start ************************************************************************************
  get currentReferences() {
    const fetched = this.noteListByIds.value ?? [];
    const localPool = this.blinko.noteList.value ?? [];
    return this.references
      .map(id => fetched.find(note => note.id === id) || localPool.find(note => note.id === id))
      .filter((note): note is any => Boolean(note && !note.isRecycle));
  }

  get unresolvedReferenceIds() {
    const resolved = this.currentReferences;
    return this.references.filter(id => !resolved?.some(note => note.id === id));
  }

  noteListByIds = new PromiseState({
    function: async ({ ids }) => {
      return await api.notes.listByIds.mutate({ ids })
    }
  })

  deleteReference = (id: number) => {
    this.references = this.references.filter(i => i != id)
  }

  addReference = (id: number) => {
    if (!this.references.includes(id)) {
      // console.log('addReference', id)
      this.references.push(id)
      this.noteListByIds.call({ ids: this.references })
      // console.log('addReference', this.references)
    }
  }

  setIsShowSearch = (show: boolean) => {
    this.isShowSearch = show
  }


  // ************************************* reference logic  end ************************************************************************************

  async handleSend() {
    if (!this.canSend || this.sending || !this.onSend) return;
    this.sending = true;
    try {
      const rawMarkdown = this.isReady && this.vditor ? (this.vditor.getValue() ?? this.draftText) : this.draftText;
      const markdown = rawMarkdown;
      const content = this.mode === 'create' && this.currentTagLabel
        ? `${markdown}\n\n${this.currentTagLabel} ` : markdown;
      const saved = await this.onSend({
        content,
        files: this.files.map(i => ({ ...i, uploadPath: i.uploadPromise.value })),
        noteType: this.noteType,
        references: [...this.references],
        referenceBaselineIds: this.referenceBaselineIds,
        metadata: this.metadata
      });
      if (saved === false) {
        if (this.references.length && this.blinko.isOnline) {
          this.noteListByIds.value = undefined;
          void this.noteListByIds.call({ ids: [...this.references] }).catch(() => undefined);
        }
        return;
      }
      this.clearEditor();
      RootStore.Get(AiStore).isWriting = false;
      eventBus.emit('editor:setFullScreen', false);
    } catch {
      RootStore.Get(ToastPlugin).error(i18n.t('operation-failed'));
    } finally {
      this.sending = false;
    }
  }

  clearEditor = () => {
    this.draftText = ''
    this.vditor?.setValue('')
    this.files = [];
    this.references = []
    this.metadata = {};
  }

  constructor() {
    makeAutoObservable(this)
  }

  init = (args: Partial<EditorStore>) => {
    Object.assign(this, args)
    //remove listener on pc
    const ir = document.querySelector('.vditor-ir .vditor-reset')
    if (ir) {
      ir.addEventListener('ondragstart', (e) => {
        if (ir.contains(e.target as Node)) {
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      }, true);
    }
  }

  isShowEditorToolbar(isPc: boolean) {
    const blinko = RootStore.Get(BlinkoStore)
    let showToolbar = true
    if (blinko.config.value?.toolbarVisibility) {
      showToolbar = blinko.config.value?.toolbarVisibility == 'always-show-toolbar' ? true : (
        blinko.config.value?.toolbarVisibility == 'hide-toolbar-on-mobile' ?
          (isPc ? true : false)
          : false
      )
    }
    return showToolbar
  }

  setFullscreen(value: boolean) {
    this.isFullscreen = value;
    if (value) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'auto';
    }
  }
}
