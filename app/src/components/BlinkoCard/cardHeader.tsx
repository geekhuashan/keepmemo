import { Icon } from '@/components/Common/Iconify/icons';
import { Copy } from '../Common/Copy';
import { LeftCickMenu, QuoteMemoAction, ShowEditTimeModel, ShowShareCardModal } from '../BlinkoRightClickMenu';
import { BlinkoStore } from '@/store/blinkoStore';
import { UserStore } from '@/store/user';
import { NoteType } from '@shared/lib/types';
import type { BlinkoItem } from '.';
import { RootStore } from '@/store';
import dayjs from '@/lib/dayjs';
import { getDisplayTime } from '@/lib/helper';
import { useTranslation } from 'react-i18next';
import { _ } from '@/lib/lodash';
import { useAgent } from '@/components/Agent/context';
import { observer } from 'mobx-react-lite';
import { AvatarAccount, CommentButton, UserAvatar } from './commentButton';
import { HistoryButton } from '../BlinkoNoteHistory/HistoryButton';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import { useMediaQuery } from 'usehooks-ts';

interface CardHeaderProps {
  blinkoItem: BlinkoItem;
  blinko: BlinkoStore;
  isShareMode: boolean;
  isExpanded?: boolean;
  account?: AvatarAccount;
}

export const CardHeader = observer(({ blinkoItem: note, blinko, isShareMode, isExpanded, account }: CardHeaderProps) => {
  const { t } = useTranslation();
  const agent = useAgent();
  const isPc = useMediaQuery('(min-width: 768px)');
  const ownsNote = Number(RootStore.Get(UserStore).id) === note.accountId;
  const date = dayjs(blinko.config.value?.isOrderByCreateTime ? note.createdAt : note.updatedAt);
  const displayDate = getDisplayTime(note.createdAt, note.updatedAt);
  const select = () => { blinko.curSelectedNote = _.cloneDeep(note); };
  const editable = !isShareMode && !blinko.isMultiSelectMode;

  const hasInlineChecklist = /[*-]\s+\[[ xX]\]/.test(note.content || '');
  const showWholeNoteTodoToggle = note.type === NoteType.TODO && editable && !hasInlineChecklist;

  return (
    <div className="keepmemo-card-header select-none" onDoubleClick={event => event.stopPropagation()}>
      <div className={`flex items-center w-full gap-1 ${isExpanded ? 'text-sm' : 'text-xs'}`}>
        {isShareMode && account && <UserAvatar account={account} blinkoItem={note} />}
        {note.isShare && !isShareMode && <span title={t('shared')}><Icon icon="prime:eye" width={15} /></span>}
        {note.isInternalShared && <span title={t('internal-shared')}><Icon icon="prime:users" width={15} /></span>}
        {showWholeNoteTodoToggle && (
          <button type="button" className="keepmemo-todo-toggle" aria-label={note.isArchived ? t('restore') : t('complete')}
            onClick={event => {
              event.stopPropagation();
              blinko.upsertNote.call({ id: note.id, isArchived: !note.isArchived });
            }}>
            <Icon icon={note.isArchived ? 'solar:refresh-circle-bold' : 'mdi:circle-outline'} width={16} height={16} />
          </button>
        )}
        <time dateTime={date.isValid() ? date.toISOString() : undefined} title={date.format('YYYY-MM-DD HH:mm:ss')}
          className={editable ? 'cursor-pointer hover:text-foreground transition-colors' : ''}
          onClick={event => {
            if (!editable) return;
            event.stopPropagation();
            select();
            ShowEditTimeModel();
          }}>{displayDate}</time>
        {!isShareMode && note.metadata?.agentSource && <span className="keepmemo-origin">
          <Icon icon="tabler:sparkles" width={12} height={12} />
          <span>{note.metadata.agentName || 'Agent'}</span>
        </span>}
        {note.isTop && <Icon className="ml-1 text-primary" icon="solar:bookmark-bold" width={14} height={14} />}
        {!blinko.isMultiSelectMode && (
          <div className="keepmemo-card-quick">
            {isPc && editable && !!note.id && !note.isRecycle && (
              <button type="button" className="keepmemo-icon keepmemo-hover-action" title={t('share-card', '分享卡片')}
                aria-label={t('share-card', '分享卡片')} onClick={event => {
                  event.stopPropagation();
                  ShowShareCardModal(note);
                }}>
                <Icon icon="tabler:photo-share" width={16} height={16} />
              </button>
            )}
            {isPc && editable && !!note.id && !note.isRecycle && !note.isOffline && (
              <button type="button" className="keepmemo-icon keepmemo-hover-action" title={t('annotate-memo', '批注')}
                aria-label={t('annotate-memo', '批注')} onClick={event => {
                  event.stopPropagation();
                  QuoteMemoAction(note.id!, isPc);
                }}>
                <Icon icon="tabler:message-plus" width={16} height={16} />
              </button>
            )}
            {editable && !!note._count?.histories && <HistoryButton noteId={note.id!}
              className="opacity-0 group-hover/card:opacity-100 cursor-pointer hover:text-primary" />}
            {isShareMode && (
              <a href={getBlinkoEndpoint('/api/rss/' + note.accountId + '/atom?row=20')} target="_blank" rel="noreferrer" title="RSS">
                <Icon icon="mingcute:rss-2-fill" width={16} height={16} />
              </a>
            )}
          </div>
        )}
        {isPc && editable && ownsNote && !!note.id && !note.isRecycle && !note.isOffline && (
          <button type="button" className="keepmemo-icon keepmemo-agent-button" title={t('agent-hand-off')}
            aria-label={t('agent-hand-off')} onClick={event => {
              event.stopPropagation();
              agent.open('organize', [note.id!]);
            }}>
            <Icon icon="tabler:stars" width={16} height={16} />
          </button>
        )}
        {editable && <LeftCickMenu className="keepmemo-icon keepmemo-more" onTrigger={select}
          agentNoteId={ownsNote && !note.isRecycle && !note.isOffline ? note.id : undefined} />}
      </div>
    </div>
  );
});
