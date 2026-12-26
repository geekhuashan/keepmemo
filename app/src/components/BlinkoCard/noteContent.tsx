import { useState } from 'react';
import { MarkdownRender } from '@/components/Common/MarkdownRender';
import { FilesAttachmentRender } from '../Common/AttachmentRender';
import { Note } from '@shared/lib/types';
import { BlinkoStore } from '@/store/blinkoStore';
import { observer } from 'mobx-react-lite';
import { ReferencesContent } from './referencesContent';
import { NoteTranscriptionPanel } from '@/components/Common/NoteTranscriptionPanel';
import { useTranslation } from 'react-i18next';

interface NoteContentProps {
  blinkoItem: Note;
  blinko: BlinkoStore;
  isExpanded?: boolean;
  isShareMode?: boolean;
}

const FOLD_CHAR_THRESHOLD = 620;
const FOLD_LINE_THRESHOLD = 14;

export const NoteContent = observer(({ blinkoItem, blinko, isExpanded, isShareMode }: NoteContentProps) => {
  const { t } = useTranslation();
  const [unfolded, setUnfolded] = useState(false);
  const raw = blinkoItem.content ?? '';
  const lineCount = raw ? raw.split('\n').length : 0;
  const shouldFold = !isExpanded && !isShareMode && (raw.length > FOLD_CHAR_THRESHOLD || lineCount > FOLD_LINE_THRESHOLD);
  const isCollapsed = shouldFold && !unfolded;

  return (
    <div className="keepmemo-note-body">
      <div className={isCollapsed ? 'keepmemo-note-folded' : ''}>
        <MarkdownRender
          content={blinkoItem.content}
          onChange={(newContent) => {
            if (isShareMode) return;
            blinkoItem.content = newContent;
            blinko.upsertNote.call({ id: blinkoItem.id, content: newContent, refresh: false });
          }}
          isShareMode={isShareMode}
          largeSpacing={isShareMode || isExpanded}
        />
      </div>
      {shouldFold && (
        <button
          type="button"
          className="keepmemo-fold-toggle"
          onClick={(e) => {
            e.stopPropagation();
            setUnfolded(v => !v);
          }}
        >
          {unfolded ? t('collapse', '收起') : t('expand-full', '展开')}
        </button>
      )}
      <ReferencesContent blinkoItem={blinkoItem} className={`${isExpanded ? 'my-4' : 'my-2'}`} />
      {!!blinkoItem.attachments?.length && (
        <div className="my-2.5">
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
