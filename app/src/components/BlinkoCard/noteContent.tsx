import { MarkdownRender } from '@/components/Common/MarkdownRender';
import { FilesAttachmentRender } from "../Common/AttachmentRender";
import { Note } from '@shared/lib/types';
import { BlinkoStore } from '@/store/blinkoStore';
import { observer } from 'mobx-react-lite';
import { ReferencesContent } from './referencesContent';
import { NoteTranscriptionPanel } from '@/components/Common/NoteTranscriptionPanel';

interface NoteContentProps {
  blinkoItem: Note;
  blinko: BlinkoStore;
  isExpanded?: boolean;
  isShareMode?: boolean;
}

export const NoteContent = observer(({ blinkoItem, blinko, isExpanded, isShareMode }: NoteContentProps) => {
  return (
    <div className="keepmemo-note-body">
      <MarkdownRender
        content={blinkoItem.content}
        onChange={(newContent) => {
          if (isShareMode) return;
          blinkoItem.content = newContent
          blinko.upsertNote.call({ id: blinkoItem.id, content: newContent, refresh: false })
        }}
        isShareMode={isShareMode}
        largeSpacing={isShareMode || isExpanded}
      />
      <ReferencesContent blinkoItem={blinkoItem} className={`${isExpanded ? 'my-4' : 'my-2'}`} />
      {!!blinkoItem.attachments?.length && (
        <div className="my-2">
          <FilesAttachmentRender files={blinkoItem.attachments} preview />
        </div>
      )}
      <NoteTranscriptionPanel
        noteId={blinkoItem.id}
        noteContent={blinkoItem.content ?? ''}
        attachments={blinkoItem.attachments ?? []}
        isShareMode={isShareMode}
        onNoteContentChange={(content) => {
          blinkoItem.content = content;
          blinko.updateTicker++;
        }}
      />
    </div>
  );
});
