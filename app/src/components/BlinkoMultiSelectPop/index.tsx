import { observer } from 'mobx-react-lite';
import { RootStore } from '@/store';
import { useTranslation } from 'react-i18next';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { ShowUpdateTagDialog } from '../Common/UpdateTagPop';
import { showTipsDialog } from '../Common/TipsDialog';
import { BlinkoStore } from '@/store/blinkoStore';
import { api } from '@/lib/trpc';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { MultiSelectToolbar } from '../Common/MultiSelectToolbar';
import { useAgent } from '../Agent/context';

export const BlinkoMultiSelectPop = observer(() => {
  const { t } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const agent = useAgent();
  const { isArchived, isRecycle } = blinko.noteListFilterConfig;
  const ids = blinko.curMultiSelectIds.slice();

  const apply = async (operation: Promise<unknown>) => {
    try {
      await RootStore.Get(ToastPlugin).promise(operation, {
        loading: t('in-progress'),
        success: t('your-changes-have-been-saved'),
        error: t('operation-failed'),
      });
      blinko.onMultiSelectRest();
      blinko.updateTicker++;
    } catch {
      // The toast reports the failure. Keep the selection available for a retry.
    }
  };

  const handOff = {
    icon: 'tabler:stars',
    text: 'Agent',
    onClick: () => {
      if (ids.length > 8) {
        RootStore.Get(ToastPlugin).error(t('agent-limit'));
        return;
      }
      agent.open('organize', ids);
      blinko.onMultiSelectRest();
    },
  };

  const archive = {
    icon: 'eva:archive-outline',
    text: isRecycle || isArchived ? t('recovery') : t('archive'),
    onClick: () => apply(api.notes.updateMany.mutate({
      ids, isArchived: isRecycle ? false : !isArchived, ...(isRecycle && { isRecycle: false }),
    })),
  };

  const addTag = {
    icon: 'solar:tag-outline',
    text: t('add-tag'),
    onClick: () => ShowUpdateTagDialog({
      type: 'select',
      onSave: tag => apply(api.tags.updateTagMany.mutate({ tag, ids })),
    }),
  };

  const remove = {
    icon: 'mingcute:delete-2-line',
    text: t('delete'),
    isDeleteButton: true,
    onClick: () => showTipsDialog({
      title: t('confirm-to-delete'),
      content: t(isRecycle ? 'batch-delete-confirm' : 'batch-trash-confirm', { count: ids.length }),
      onConfirm: () => {
        RootStore.Get(DialogStandaloneStore).close();
        return apply(isRecycle ? api.notes.deleteMany.mutate({ ids }) : api.notes.trashMany.mutate({ ids }));
      },
    }),
  };

  return (
    <MultiSelectToolbar
      show={blinko.isMultiSelectMode}
      actions={isRecycle ? [archive, remove] : [handOff, archive, addTag, remove]}
      onClose={() => blinko.onMultiSelectRest()}
    />
  );
});
