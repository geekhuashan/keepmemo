import { Icon } from '@/components/Common/Iconify/icons';
import { SendIcon } from '../../../Icons';
import { EditorStore } from '../../editorStore';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';

interface Props {
  store: EditorStore;
  isSendLoading?: boolean;
}

export const SendButton = observer(({ store, isSendLoading }: Props) => {
  const { t } = useTranslation();
  const busy = isSendLoading || store.sending || store.files?.some(file => file.uploadPromise?.loading?.value);
  const disabled = busy || !store.canSend;
  return (
    <button type="button" className={`keepmemo-send ${disabled ? 'keepmemo-send-disabled' : ''}`} disabled={disabled}
      aria-label={t('save')} title={t('save')}
      onClick={() => store.handleSend()}>
      {busy ? <Icon icon="eos-icons:three-dots-loading" width={22} height={22} /> : <SendIcon />}
    </button>
  );
});
