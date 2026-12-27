import { useLayoutEffect, useRef, useState } from 'react';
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

export const NoteContent = observer(({ blinkoItem, blinko, isExpanded, isShareMode }: NoteContentProps) => {
  const { t } = useTranslation();
  const [unfolded, setUnfolded] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const [foldHeight, setFoldHeight] = useState<number>();
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || isExpanded || isShareMode) {
      setFoldHeight(undefined);
      return;
    }
    // Measure rendered Markdown, including wrapped lists and late-loading images.
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(content).lineHeight);
      const limit = lineHeight * 6;
      if (content.offsetHeight <= limit + lineHeight / 2) {
        setFoldHeight(undefined);
        return;
      }
      // Keep the last visible line intact even when list items have extra margins.
      const range = document.createRange();
      range.selectNodeContents(content);
      const top = content.getBoundingClientRect().top;
      const crossing = Array.from(range.getClientRects()).find(rect =>
        rect.height <= lineHeight * 1.5 && rect.top < top + limit && rect.bottom > top + limit
      );
      setFoldHeight(crossing ? Math.floor(crossing.top - top) : limit);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [isExpanded, isShareMode]);
  const isCollapsed = foldHeight !== undefined && !unfolded;

  return (
    <div className="keepmemo-note-body">
      <div style={{ maxHeight: isCollapsed ? foldHeight : undefined }} className={isCollapsed ? 'keepmemo-note-folded' : ''}>
        <div ref={contentRef} className="flow-root">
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
      </div>
      {foldHeight !== undefined && (
        <button
          type="button"
          aria-expanded={unfolded}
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
