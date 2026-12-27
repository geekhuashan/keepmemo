import { observer } from "mobx-react-lite"
import Editor from "../Common/Editor/LazyEditor"
import { RootStore } from "@/store"
import { BlinkoStore } from "@/store/blinkoStore"
import dayjs from "@/lib/dayjs"
import { useEffect, useRef } from "react"
import { Note, NoteType } from "@shared/lib/types"
import { useLocation, useNavigate, useSearchParams } from "react-router-dom"

type IProps = {
  mode: 'create' | 'edit',
  onSended?: () => void,
  onCancel?: () => void,
  onHeightChange?: (height: number) => void,
  height?: number,
  isInDialog?: boolean,
  withoutOutline?: boolean,
  initialData?: { file?: File, text?: string },
  originReferenceIds?: number[],
  targetNote?: Note,
  showTopToolbar?: boolean
}

export const BlinkoEditor = observer(({ mode, onSended, onCancel, onHeightChange, isInDialog, withoutOutline, initialData, originReferenceIds, targetNote, showTopToolbar = false }: IProps) => {
  const isCreateMode = mode == 'create'
  const blinko = RootStore.Get(BlinkoStore)
  const activeNote = isCreateMode ? undefined : (targetNote ?? blinko.curSelectedNote ?? undefined);
  const editedNoteId = isCreateMode ? undefined : activeNote?.id;
  const editorRef = useRef<any>(null)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const location = useLocation()

  const store = RootStore.Local(() => ({
    get noteContent() {
      if (isCreateMode) {
        try {
          const local = blinko.createContentStorage.value
          const blinkoContent = blinko.noteContent
          return local?.content || blinkoContent
        } catch (error) {
          return ''
        }
      } else {
        try {
          if (!activeNote) return '';
          const local = blinko.editContentStorage.list?.find(i => Number(i.id) == Number(activeNote.id))
          const blinkoContent = activeNote?.content ?? ''
          return local?.content ?? blinkoContent
        } catch (error) {
          return ''
        }
      }
    },
    set noteContent(v: string) {
      if (isCreateMode) {
        try {
          blinko.noteContent = v
          blinko.createContentStorage.save({ content: v })
        } catch (error) {
          console.error(error)
        }
      } else {
        try {
          if (!activeNote) return;
          if (blinko.curSelectedNote && Number(blinko.curSelectedNote.id) === Number(activeNote.id)) {
            blinko.curSelectedNote.content = v
          }
          const hasLocal = blinko.editContentStorage.list?.find(i => Number(i.id) == Number(activeNote.id))
          if (hasLocal) {
            hasLocal.content = v
            blinko.editContentStorage.save()
          } else {
            blinko.editContentStorage.push({ content: v, id: Number(activeNote.id) })
          }
        } catch (error) {
          console.error(error)
        }
      }
    },
    get files(): any {
      if (mode == 'create') {
        const attachments = blinko.createAttachmentsStorage.list
        if (attachments.length) {
          return (attachments)
        } else {
          return []
        }
      } else {
        return activeNote?.attachments ?? []
      }
    }
  }))

  useEffect(() => {
    blinko.isCreateMode = mode == 'create'
    if (mode == 'create') {
      const local = blinko.createContentStorage.value
      if (local && local.content != '') {
        blinko.noteContent = local.content
      }
    } else {
      try {
        if (!blinko.curSelectedNote) return;
        const local = blinko.editContentStorage.list?.find(i => Number(i.id) == Number(blinko.curSelectedNote!.id))
        if (local) {
          blinko.curSelectedNote.content = local.content
        }
      } catch (error) {
        console.error(error)
      }
    }
  }, [mode])

  // Use Tauri hotkey hook


  return <div className={`h-full flex flex-col ${isCreateMode ? 'keepmemo-flomo-composer' : ''} ${isInDialog ? 'keepmemo-compose-dialog' : ''}`} ref={editorRef} id='global-editor' data-tauri-drag-region onClick={() => {
    blinko.isCreateMode = mode == 'create'
  }}>
    <Editor
      key={editedNoteId ?? mode}
      mode={mode}
      editorId={editedNoteId ? `vditor-edit-${editedNoteId}` : `vditor-${mode}`}
      onCancel={onCancel}
      originFiles={store.files}
      originReference={isCreateMode ? (originReferenceIds ?? []) : (activeNote?.references?.map(i => i.toNoteId) ?? [])}
      content={store.noteContent}
      onChange={v => {
        store.noteContent = v
      }}
      withoutOutline={withoutOutline}
      initialData={initialData}
      showTopToolbar={showTopToolbar}
      onHeightChange={() => {
        onHeightChange?.(editorRef.current?.clientHeight ?? 75)
        if (editorRef.current) {
          const editorElement = document.getElementById('global-editor');
          if (editorElement && editorElement.children[0]) {
            //@ts-ignore
            editorElement.__storeInstance = editorElement.children[0].__storeInstance;
          }
        }
      }}
      isSendLoading={blinko.upsertNote.loading.value}
      bottomSlot={
        !isCreateMode && activeNote?.createdAt
          ? <div className='text-xs text-desc'>{dayjs(activeNote.createdAt).format("YYYY-MM-DD HH:mm")}</div>
          : undefined
      }
      onSend={async ({ content, files, references, referenceBaselineIds, noteType, metadata }) => {
        const attachments = files.map(file => ({ name: file.name, path: file.uploadPath, size: file.size, type: file.type }));
        if (isCreateMode) {
          const saved = await blinko.upsertNote.call({
            type: noteType, references, refresh: false, content, metadata, clearEditorOnCreate: false,
            //@ts-ignore Upload binding only needs the attachment fields sent to the API.
            attachments,
          });
          if (!saved?.id) return false;
          blinko.noteContent = '';
          blinko.createAttachmentsStorage.clear()
          blinko.createContentStorage.value = { content: '' };
          blinko.createContentStorage.clear()
          if (blinko.noteTypeDefault == NoteType.NOTE && searchParams.get('path') != 'notes') {
            await navigate('/?path=notes')
            blinko.forceQuery++
          }
          if (blinko.noteTypeDefault == NoteType.BLINKO && location.pathname != '/') {
            await navigate('/')
            blinko.forceQuery++
          }
          blinko.updateTicker++
        } else {
          if (!editedNoteId) return false;
          const saved = await blinko.upsertNote.call({
            id: editedNoteId,
            type: noteType,
            content,
            //@ts-ignore Upload binding only needs the attachment fields sent to the API.
            attachments,
            references,
            referenceBaselineIds,
            metadata,
          });
          if (!saved?.id) return false;
          blinko.editAttachmentsStorage.removeByFind(item => Number(item.id) === editedNoteId);
          blinko.editContentStorage.removeByFind(item => Number(item.id) === editedNoteId);
        }
        onSended?.()
      }} />
  </div>
})


