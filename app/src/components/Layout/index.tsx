import React, { useEffect, useState } from 'react';
import { Icon } from '@/components/Common/Iconify/icons';
import { UserStore } from '@/store/user';
import { observer } from 'mobx-react-lite';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { useTranslation } from 'react-i18next';
import { BaseStore } from '@/store/baseStore';
import { ScrollArea } from '../Common/ScrollArea';
import { BlinkoRightClickMenu } from '@/components/BlinkoRightClickMenu';
import { useMediaQuery } from 'usehooks-ts';
import { slide as Menu } from 'react-burger-menu';
import { eventBus } from '@/lib/event';
import AiWritePop from '../Common/PopoverFloat/aiWritePop';
import { Sidebar } from './Sidebar';
import { MobileNavBar } from './MobileNavBar';
import FilterPop from '../Common/PopoverFloat/filterPop';
import { api } from '@/lib/trpc';
import { showTipsDialog } from '../Common/TipsDialog';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { BarSearchInput } from './BarSearchInput';
import { BlinkoNotification } from '@/components/BlinkoNotification';
import { AiStore } from '@/store/aiStore';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getSearchWithClearedFilters } from '@/lib/searchFilters';
import dayjs from '@/lib/dayjs';
import { AgentHost } from '@/components/Agent';

export const SideBarItem = 'p-2 flex flex-row items-center cursor-pointer gap-2 hover:bg-hover rounded-xl !transition-all';

export const getFixedHeaderBackground = () => document.documentElement.classList.contains('dark') ? '#161819ed' : '#ffffffed';

const PageTitle = observer(() => {
  const { t } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const base = RootStore.Get(BaseStore);
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const feed = pathname === '/';
  const trash = feed && params.get('path') === 'trash';
  const from = params.get('from');
  const to = params.get('to');
  const tag = blinko.tagList.value?.falttenTags.find(item => item.id === Number(params.get('tagId')));
  const filtered = feed && getSearchWithClearedFilters(params) !== (params.size ? '?' + params.toString() : '');
  let title = t(base.currentTitle || 'all-notes');

  if (pathname === '/ai') title = RootStore.Get(AiStore).currentConversation.value?.title || title;
  if (filtered) {
    if (params.has('searchText')) title = '“' + params.get('searchText') + '”';
    else if (tag) title = '#' + tag.name;
    else if (from && to && from !== to) title = from + ' – ' + to;
    else if (from) title = from === dayjs().format('YYYY-MM-DD') ? t('today') : from;
    else title = t('filtered-notes');
  }

  if (feed && blinko.isMultiSelectMode) {
    return (
      <div className="keepmemo-page-title">
        <h1 aria-live="polite">{t('selection-count', { count: blinko.curMultiSelectIds.length })}</h1>
        <button className="keepmemo-icon" aria-label={t('cancel')} onClick={() => blinko.onMultiSelectRest()}>
          <Icon icon="tabler:x" width={17} height={17} />
        </button>
      </div>
    );
  }

  const emptyTrash = () => showTipsDialog({
    size: 'sm',
    title: t('empty-trash'),
    content: t('empty-trash-confirm'),
    onConfirm: async () => {
      await RootStore.Get(ToastPlugin).promise(api.notes.clearRecycleBin.mutate(), {
        loading: t('in-progress'),
        success: <b>{t('your-changes-have-been-saved')}</b>,
        error: <b>{t('operation-failed')}</b>,
      });
      blinko.updateTicker++;
      RootStore.Get(DialogStandaloneStore).close();
    },
  });

  return (
    <div className="keepmemo-page-title">
      <h1 title={title}>{title}</h1>
      {filtered ? (
        <button className="keepmemo-icon" aria-label={t('clear-filters')} title={t('clear-filters')}
          onClick={() => setParams(getSearchWithClearedFilters(params))}>
          <Icon icon="tabler:x" width={17} height={17} />
        </button>
      ) : feed && (
        <button className={trash ? 'keepmemo-icon text-danger' : 'keepmemo-icon keepmemo-refresh'}
          aria-label={trash ? t('empty-trash') : t('refresh')} title={trash ? t('empty-trash') : t('refresh')}
          onClick={trash ? emptyTrash : () => { blinko.updateTicker++; }}>
          <Icon icon={trash ? 'mingcute:delete-2-line' : 'fluent:arrow-sync-12-filled'} width={17} height={17} />
        </button>
      )}
      {!base.isOnline && <span className="text-warning text-xs">{t('offline-status')}</span>}
    </div>
  );
});

export const CommonLayout = observer(({ children, header }: { children?: React.ReactNode; header?: React.ReactNode }) => {
  const [isOpen, setOpen] = useState(false);
  const isPc = useMediaQuery('(min-width: 768px)');
  const { t } = useTranslation();
  const user = RootStore.Get(UserStore);
  const navigate = useNavigate();
  const blinko = RootStore.Get(BlinkoStore);
  const base = RootStore.Get(BaseStore);
  const { pathname } = useLocation();
  const feed = pathname === '/';
  const centered = feed || pathname === '/detail' || pathname === '/review' || pathname === '/ai';
  blinko.use();
  user.use();
  base.useInitApp();

  useEffect(() => {
    const close = () => setOpen(false);
    if (isPc) close();
    eventBus.on('close-sidebar', close);
    return () => { eventBus.off('close-sidebar', close); };
  }, [isPc]);

  if (['/signin', '/quicknote', '/quickai', '/quicktool', '/signup', '/api-doc', '/editor', '/oauth-callback'].includes(pathname)
    || pathname.includes('/share') || pathname.includes('/ai-share')) return <>{children}</>;

  const width = blinko.config.value?.maxHomePageWidth;
  return (
    <AgentHost key={user.id}>
      <div id="outer-container" className={`h-mobile-full keepmemo-flomo-shell ${centered ? 'keepmemo-centered' : ''} ${feed ? 'keepmemo-feed-page' : ''}`}
        style={{ '--memo-width': width ? width + 'px' : undefined, '--sidebar-width': base.sideBarWidth + 'px' } as React.CSSProperties}>
        <AiWritePop />
        {isPc ? <Sidebar /> : (
          <Menu disableAutoFocus isOpen={isOpen} onClose={() => setOpen(false)} width="min(320px, 88vw)"
            customBurgerIcon={false} customCrossIcon={false}>
            <Sidebar onItemClick={() => setOpen(false)} />
          </Menu>
        )}
        <main id="page-wrap" className="keepmemo-flomo-main">
          <header className="blinko-mobile-header keepmemo-flomo-header">
            {pathname === '/detail' ? (
              <button type="button" className="keepmemo-icon" aria-label={t('back')} title={t('back')}
                onClick={() => window.history.state?.idx > 0 || window.history.state?.usr?.fromAgent ? navigate(-1) : navigate('/', { replace: true })}>
                <Icon icon="tabler:chevron-left" width={23} height={23} />
              </button>
            ) : !isPc && (
              <button type="button" className="keepmemo-icon" onClick={() => setOpen(true)} aria-label={t('open-sidebar')}>
                <Icon height={23} icon="solar:hamburger-menu-outline" width={23} />
              </button>
            )}
            <PageTitle />
            <div className="keepmemo-header-actions">
              <BarSearchInput isPc={isPc} />
              {feed && <FilterPop />}
              <BlinkoNotification />
            </div>
            {header}
          </header>
          <ScrollArea className="keepmemo-flomo-scroll">
            <div className="relative flex h-full w-full flex-col layout-container">{children}</div>
          </ScrollArea>
          {!isPc && <MobileNavBar />}
          <BlinkoRightClickMenu />
        </main>
      </div>
    </AgentHost>
  );
});
