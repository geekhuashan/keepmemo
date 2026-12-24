import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { ShowEditBlinkoModel } from '../BlinkoRightClickMenu';
import { FocusEditorFixMobile } from '@/components/Common/Editor/editorUtils';
import { eventBus } from '@/lib/event';

export const BlinkoAddButton = ({ compact = false }: { compact?: boolean }) => {
  const { t } = useTranslation();

  return (
    <div className={compact ? 'keepmemo-capture' : 'keepmemo-quick-entry'}>
      <button type="button" className="keepmemo-write" aria-label={t('write-memo')} onClick={() => {
        ShowEditBlinkoModel('2xl', 'create');
        FocusEditorFixMobile();
      }}>
        <Icon icon="tabler:plus" width={23} height={23} />
        {!compact && <span>{t('write-memo')}</span>}
      </button>
      <button type="button" className="keepmemo-voice" aria-label={t('recording')} title={t('recording')} onClick={() => {
        ShowEditBlinkoModel('2xl', 'create');
        window.setTimeout(() => eventBus.emit('editor:startAudioRecording'), 300);
      }}>
        <Icon icon="hugeicons:mic-01" width={22} height={22} />
        {compact && <span>{t('voice-memo')}</span>}
      </button>
    </div>
  );
};
