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
import Menu from 'react-burger-menu/lib/menus/slide';
import { eventBus } from '@/lib/event';
import AiWritePop from '../Common/PopoverFloat/aiWritePop';
import { CaptureStatsProvider } from './CaptureStats';
import { Sidebar } from './Sidebar';
import { MobileFlomoComposer } from './MobileFlomoComposer';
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

export const getFixedHeaderBackground = () => document.documentElement.classList.contains('dark') ? '#131514ed' : '#fafafaed';

const PageTitle = observer(({ mobile }: { mobile: boolean }) => {
  const { t } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const base = RootStore.Get(BaseStore);
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const feed = pathname === '/';
  const trash = feed && params.get('path') === 'trash';
  const archived = feed && params.get('path') === 'archived';
  const from = params.get('from');
  const to = params.get('to');
  const tag = blinko.tagList.value?.falttenTags.find(item => item.id === Number(params.get('tagId')));
  const filtered = feed && getSearchWithClearedFilters(params) !== (params.size ? '?' + params.toString() : '');
  let title = feed ? (trash ? t('trash') : archived ? t('archived') : blinko.config.value?.customTitle || t('blinko')) : t(base.currentTitle || 'all-notes');

  if (pathname === '/review') title = t(params.get('mode') === 'random' ? 'random-mode' : 'daily-review');
  if (pathname === '/ai') title = RootStore.Get(AiStore).currentConversation.value?.title || title;
  if (filtered) {
    if (params.has('searchText')) title = '“' + params.get('searchText') + '”';
    else if (tag) title = '#' + tag.name;
    else if (from && to && from !== to) title = from + ' – ' + to;
    else if (from) title = from === dayjs().format('YYYY-MM-DD') ? t('today') : from;
    else if (params.has('withoutTag')) title = t('no-tag');
    else if (params.has('withFile')) title = t('has-file');
    else if (params.has('withLink')) title = t('has-link');
    else if (params.has('hasTodo')) title = t('has-todo');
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
      <h1 title={title}>{feed && mobile ? <FilterPop label={title} /> : title}</h1>
      {filtered ? (
        <button className="keepmemo-icon" aria-label={t('clear-filters')} title={t('clear-filters')}
          onClick={() => setParams(getSearchWithClearedFilters(params))}>
          <Icon icon="tabler:x" width={17} height={17} />
        </button>
      ) : trash && (
        <button className="keepmemo-icon text-danger"
          aria-label={t('empty-trash')} title={t('empty-trash')}
          onClick={emptyTrash}>
          <Icon icon="mingcute:delete-2-line" width={17} height={17} />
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

  if (!user.isLogin || user.requiresTwoFactor
    || ['/signin', '/quicknote', '/quickai', '/quicktool', '/signup', '/api-doc', '/editor', '/oauth-callback'].includes(pathname)
    || pathname.includes('/share') || pathname.includes('/ai-share')) return <>{children}</>;

  const width = blinko.config.value?.maxHomePageWidth;
  return (
    <AgentHost key={user.id}>
      <CaptureStatsProvider>
        <div id="outer-container" className={`h-mobile-full keepmemo-flomo-shell ${centered ? 'keepmemo-centered' : ''} ${feed ? 'keepmemo-feed-page' : ''}`}
          style={{ '--memo-width': width ? width + 'px' : undefined, '--sidebar-width': base.sideBarWidth + 'px' } as React.CSSProperties}>
          <AiWritePop />
          {isPc ? <Sidebar /> : (
            <Menu disableAutoFocus isOpen={isOpen} onClose={() => setOpen(false)} width="min(336px, 81vw)"
              customBurgerIcon={false} customCrossIcon={false}>
              <Sidebar onItemClick={() => setOpen(false)} />
            </Menu>
          )}
          <main id="page-wrap" className="keepmemo-flomo-main" data-drawer-open={isOpen}>
            <header className="blinko-mobile-header keepmemo-flomo-header">
              {pathname === '/detail' ? (
                <button type="button" className="keepmemo-icon" aria-label={t('back')} title={t('back')}
                  onClick={() => window.history.state?.idx > 0 || window.history.state?.usr?.fromAgent ? navigate(-1) : navigate('/', { replace: true })}>
                  <Icon icon="tabler:chevron-left" width={23} height={23} />
                </button>
              ) : !isPc && (
                <button type="button" className="keepmemo-icon" onClick={() => setOpen(true)} aria-label={t('open-sidebar')}>
                  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 9h14M5 15h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
              )}
              <PageTitle mobile={!isPc} />
              <div className="keepmemo-header-actions">
                <BarSearchInput isPc={isPc} />
                {feed && isPc && <FilterPop />}
              </div>
              {header}
            </header>
            <ScrollArea className="keepmemo-flomo-scroll">
              <div className="relative flex h-full w-full flex-col layout-container">{children}</div>
            </ScrollArea>
            {!isPc && <MobileFlomoComposer />}
            <BlinkoRightClickMenu />
          </main>
        </div>
      </CaptureStatsProvider>
    </AgentHost>
  );
});
