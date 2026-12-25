import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { ShowEditBlinkoModel } from '../BlinkoRightClickMenu';
import { FocusEditorFixMobile } from '@/components/Common/Editor/editorUtils';
import { eventBus } from '@/lib/event';

export const BlinkoAddButton = ({ compact = false }: { compact?: boolean }) => {
  const { t } = useTranslation();

  return (
    <div className={compact ? 'keepmemo-capture keepmemo-capture-single' : 'keepmemo-quick-entry'}>
      <button type="button" className="keepmemo-write" aria-label={t('write-memo')} onClick={() => {
        ShowEditBlinkoModel('2xl', 'create');
        FocusEditorFixMobile();
      }}>
        <Icon icon="tabler:plus" width={24} height={24} />
        {!compact && <span>{t('write-memo')}</span>}
      </button>
      {!compact && (
        <button type="button" className="keepmemo-voice" aria-label={t('recording')} title={t('recording')} onClick={() => {
          ShowEditBlinkoModel('2xl', 'create');
          window.setTimeout(() => eventBus.emit('editor:startAudioRecording'), 300);
        }}>
          <Icon icon="hugeicons:mic-01" width={22} height={22} />
        </button>
      )}
    </div>
  );
};
