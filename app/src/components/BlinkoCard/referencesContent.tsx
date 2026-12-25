import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { cn } from '@heroui/theme';
import { api } from '@/lib/trpc';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import { notePreview } from '@/lib/notePreview';
import { getDisplayTime } from '@/lib/helper';
import { RootStore } from '@/store';
import { UserStore } from '@/store/user';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { Icon } from '@/components/Common/Iconify/icons';
import { BlinkoCard, type BlinkoItem } from './index';

type NoteReference = NonNullable<BlinkoItem['references']>[number] & { publicPath?: string };

export const ReferencesContent = observer(({ blinkoItem, className }: { blinkoItem: BlinkoItem; className?: string }) => {
  const { t } = useTranslation();
  const user = RootStore.Get(UserStore);
  const [expanded, setExpanded] = useState(false);
  const [opening, setOpening] = useState<number>();
  const links = [
    ...(blinkoItem.references ?? []).map(({ toNoteId, toNote, publicPath }: NoteReference) => ({
      id: toNoteId, note: toNote, incoming: false, publicPath,
    })),
    ...(blinkoItem.referencedBy ?? []).map(link => ({ id: link.fromNoteId, note: link.fromNote, incoming: true, publicPath: undefined })),
  ].filter(link => link.id && (link.publicPath || (user.isLogin && link.note)));
  if (!links.length) return null;
  const visible = links.slice(0, 2);

  const open = async (id: number) => {
    if (opening || !user.isLogin) return;
    const accountId = user.id;
    setOpening(id);
    try {
      const note = await api.notes.detail.mutate({ id });
      if (!user.isLogin || user.id !== accountId) return;
      if (!note || note.isRecycle) throw new Error('Source unavailable');
      DialogStandaloneStore.show({
        onlyContent: true,
        showOnlyContentCloseButton: true,
        size: '4xl',
        content: <BlinkoCard blinkoItem={note} withoutHoverAnimation />,
      });
    } catch {
      RootStore.Get(ToastPlugin).error(t('load-failed'));
    } finally {
      setOpening(undefined);
    }
  };

  return (
    <div className={cn('keepmemo-links', className)} onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}>
      {(expanded ? links : visible).map(({ id, note, incoming, publicPath }) => {
        const key = (incoming ? 'from-' : 'to-') + id;
        const preview = <>
          <span className="keepmemo-link-meta">
            <Icon icon={incoming ? 'tabler:corner-down-right' : 'iconamoon:arrow-top-right-1'} width={14} height={14} />
            <strong>{t(incoming ? 'reference-by' : 'reference')}</strong>
            <time>{getDisplayTime(note?.createdAt, note?.updatedAt)}</time>
          </span>
          <span className="keepmemo-link-summary">{notePreview(note?.content ?? '') || t('no-content')}</span>
        </>;
        return publicPath ? (
          <a key={key} className={`blinko-reference ${incoming ? 'keepmemo-backlink' : ''}`} href={getBlinkoEndpoint(publicPath)}>{preview}</a>
        ) : (
          <button key={key} className={`blinko-reference ${incoming ? 'keepmemo-backlink' : ''}`} type="button" disabled={!!opening} onClick={() => open(id)}>
            {preview}
          </button>
        );
      })}
      {links.length > visible.length && <button type="button" className="keepmemo-links-more" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        {expanded ? t('show-less') : t('more-references', { count: links.length - visible.length })}
      </button>}
    </div>
  );
});
