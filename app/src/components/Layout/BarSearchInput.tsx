import { useEffect, useState } from 'react';
import { Icon } from '@/components/Common/Iconify/icons';
import { useTranslation } from 'react-i18next';
import { eventBus } from '@/lib/event';
import { GlobalSearch } from './GlobalSearch';

export function BarSearchInput({ isPc }: { isPc: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const keyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        show();
      }
    };
    eventBus.on('open-global-search', show);
    window.addEventListener('keydown', keyDown);
    return () => {
      eventBus.off('open-global-search', show);
      window.removeEventListener('keydown', keyDown);
    };
  }, []);

  return (
    <>
      {open && <GlobalSearch isOpen={open} onOpenChange={setOpen} />}
      <button type="button" className={isPc ? 'keepmemo-search-button' : 'keepmemo-icon'} aria-label={t('search-notes')}
        onClick={() => setOpen(true)}>
        <Icon icon="lets-icons:search" width={isPc ? 18 : 23} height={isPc ? 18 : 23} />
        {isPc && <>{t('search-notes')}<kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd></>}
      </button>
    </>
  );
}
