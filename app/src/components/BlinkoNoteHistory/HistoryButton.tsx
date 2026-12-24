import { observer } from 'mobx-react-lite';
import { Icon } from '@/components/Common/Iconify/icons';
import { Tooltip } from '@heroui/react';
import { RootStore } from '@/store';
import { DialogStore } from '@/store/module/Dialog';
import NoteHistoryModal from './NoteHistoryModal';
import { useTranslation } from 'react-i18next';
import i18n from '@/lib/i18n';

interface HistoryButtonProps {
  noteId: number;
  className?: string;
}

export const showNoteHistory = (noteId: number) => {
  RootStore.Get(DialogStore).setData({
    isOpen: true,
    size: '2xl',
    title: i18n.t('Note History'),
    content: <NoteHistoryModal noteId={noteId} />,
  });
};

export const HistoryButton = observer(({ noteId, className = '' }: HistoryButtonProps) => {
  const { t } = useTranslation();
  const handleOpenHistory = (e) => {
    e.stopPropagation();
    showNoteHistory(noteId);
  };

  return (
    <Tooltip content={t('View History Versions')}>
      <div className="flex items-center gap-2">
        <Icon className={className} onClick={handleOpenHistory} icon="lucide:history" width="16" height="16" />
      </div>
    </Tooltip>
  );
});

export default HistoryButton;
