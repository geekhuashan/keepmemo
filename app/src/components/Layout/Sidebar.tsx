import { Icon } from '@/components/Common/Iconify/icons';
import { observer } from 'mobx-react-lite';
import { Button, ScrollShadow } from '@heroui/react';
import { RootStore } from '@/store';
import { BaseStore } from '@/store/baseStore';
import { SideBarItem } from './index';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from 'usehooks-ts';
import { TagListPanel } from '../Common/TagListPanel';
import { useEffect, useMemo, useState } from 'react';
import { BlinkoStore } from '@/store/blinkoStore';
import { useLocation, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { UserStore } from '@/store/user';
import dayjs from '@/lib/dayjs';

interface SidebarProps {
  onItemClick?: () => void;
}

export const Sidebar = observer(({ onItemClick }: SidebarProps) => {
  const isPc = useMediaQuery('(min-width: 768px)');
  const { t } = useTranslation();
  const base = RootStore.Get(BaseStore);
  const user = RootStore.Get(UserStore);
  const navigate = useNavigate();
  const blinkoStore = RootStore.Get(BlinkoStore);
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const routerInfo = {
    pathname: location.pathname,
    searchParams
  };

  const primaryRoutes = [...base.routerList]
    .filter(i => !i.hiddenSidebar && ['blinko', 'notes', 'todo'].includes(i.title))
    .sort((a, b) => ['notes', 'blinko', 'todo'].indexOf(a.title) - ['notes', 'blinko', 'todo'].indexOf(b.title));
  const secondaryRoutes = base.routerList.filter(i => !i.hiddenSidebar && ['analytics', 'resources', 'archived'].includes(i.title));
  const hasSecondaryRouteActive = secondaryRoutes.some(i => base.isSideBarActive(routerInfo, i));
  const [showMoreRoutes, setShowMoreRoutes] = useState(hasSecondaryRouteActive);

  const currentPath = searchParams.get('path');
  const notes = currentPath === 'notes'
    ? (blinkoStore.noteOnlyList.value ?? [])
    : currentPath === 'todo'
      ? (blinkoStore.todoList.value ?? [])
      : currentPath === 'all'
        ? (blinkoStore.noteList.value ?? [])
        : currentPath === 'archived'
          ? (blinkoStore.archivedList.value ?? [])
          : currentPath === 'trash'
            ? (blinkoStore.trashList.value ?? [])
            : (blinkoStore.blinkoList.value ?? []);
  const noteCount = notes.length;
  const tagCount = blinkoStore.tagList.value?.pathTags?.length ?? 0;
  const daysActive = useMemo(() => {
    const firstNoteCreatedAt = [...notes, ...(blinkoStore.noteList.value ?? [])]
      .map(note => note.createdAt)
      .filter(Boolean)
      .sort((a, b) => dayjs(a).valueOf() - dayjs(b).valueOf())[0];
    const accountCreatedAt = firstNoteCreatedAt || user.userInfo.value?.createdAt;
    return accountCreatedAt ? Math.max(1, dayjs().diff(dayjs(accountCreatedAt), 'day')) : 0;
  }, [notes, blinkoStore.noteList.value, user.userInfo.value?.createdAt]);
  const activityDays = useMemo(() => {
    const dates = new Set(notes.map(note => dayjs(note.createdAt).format('YYYY-MM-DD')));
    return Array.from({ length: 112 }, (_, index) => {
      const date = dayjs().subtract(111 - index, 'day');
      return {
        key: date.format('YYYY-MM-DD'),
        active: dates.has(date.format('YYYY-MM-DD')),
      };
    });
  }, [notes]);

  const extraRoutes = [
    { title: 'daily-review', label: t('daily-review', '每日回顾'), href: '/review', icon: 'mingcute:sparkles-2-line' },
    ...(base.routerList.some(route => route.title === 'AI')
      ? [{ title: 'AI', label: t('AI', 'AI洞察'), href: '/ai', icon: 'hugeicons:ai-beautify' }]
      : []),
    { title: 'random-mode', label: t('random-mode', '随机漫游'), href: '/review', icon: 'tabler:cards' },
  ];

  useEffect(() => {
    console.log('router.query');
    if (!isPc) {
      base.collapseSidebar();
    }
  }, [isPc]);

  return (
    <div
      style={{ width: isPc ? `${base.sideBarWidth}px` : '100%' }}
      className={`flex h-full flex-1 flex-col p-4 relative bg-background keepmemo-flomo-sidebar
        ${base.isSidebarCollapsed ? 'keepmemo-sidebar-collapsed' : ''}
        ${!base.isDragging ? '!transition-all duration-300' : 'transition-none'} 
        group/sidebar`}
    >
      {!base.isSidebarCollapsed && (
        <div
          className={`absolute right-0 top-0 h-full w-2 cursor-col-resize z-49
            ${base.isResizing ? 'bg-primary/40' : ''}`}
          onMouseDown={base.startResizing}
          onClick={(e) => e.stopPropagation()}
          style={{ touchAction: 'none' }}
        />
      )}

      <div className={`keepmemo-account-row ${base.isSidebarCollapsed ? 'keepmemo-account-row-collapsed' : ''}`}>
        {base.isSidebarCollapsed ? (
          <button className="keepmemo-collapsed-mark" type="button" onClick={base.toggleSidebar} aria-label="Expand sidebar">
            <span className="keepmemo-brand-mark" aria-hidden="true" />
          </button>
        ) : (
          <div className="keepmemo-profile-summary">
            <button
              type="button"
              className="keepmemo-profile-name"
              onClick={() => {
                navigate('/settings');
                onItemClick?.();
              }}
            >
              <span>{user.nickname || user.name || 'KeepMemo'}</span>
              {user.isSuperAdmin && <span className="keepmemo-pro-badge">PRO</span>}
            </button>
            <Button
              isIconOnly
              variant="light"
              className="keepmemo-sidebar-toggle opacity-0 group-hover/sidebar:opacity-100"
              onPress={base.toggleSidebar}
              aria-label="Collapse sidebar"
            >
              <Icon icon="mdi:chevron-left" width="18" height="18" />
            </Button>
          </div>
        )}

        {!base.isSidebarCollapsed && (
          <>
            <div className="keepmemo-stat-strip" aria-label="KeepMemo statistics">
              <div><strong>{noteCount}</strong><span>{t('notes', '笔记')}</span></div>
              <div><strong>{tagCount}</strong><span>{t('tags', '标签')}</span></div>
              <div><strong>{daysActive}</strong><span>{t('days', '天')}</span></div>
            </div>
            <div className="keepmemo-activity-card">
              <div className="keepmemo-activity-grid" aria-label="Recent activity">
                {activityDays.map(day => <span key={day.key} className={day.active ? 'is-active' : ''} title={day.key} />)}
              </div>
              <div className="keepmemo-activity-months"><span>{dayjs().subtract(3, 'month').format('M月')}</span><span>{dayjs().subtract(2, 'month').format('M月')}</span><span>{dayjs().subtract(1, 'month').format('M月')}</span></div>
            </div>
          </>
        )}
      </div>

      <ScrollShadow className="-mr-[16px] mt-[-5px] h-full max-h-full pr-6 hide-scrollbar keepmemo-nav-scroll">
        <div className={`flex flex-col gap-1 mt-4 font-semibold ${base.isSidebarCollapsed ? 'items-center gap-4' : ''}`}>
          {primaryRoutes.map((i) => (
              <Link
                key={i.title}
                to={i.href}
                data-keepmemo-route={i.title}
                onClick={() => {
                  base.currentRouter = i;
                  onItemClick?.();
                }}
                className={`flex items-center gap-1 group ${SideBarItem} ${base.isSideBarActive(routerInfo, i) ? '!bg-primary/10 !text-primary' : ''}`}
              >
                <Icon className={`${base.isSidebarCollapsed ? 'mx-auto' : ''}`} icon={i.icon} width="20" height="20" />
                {!base.isSidebarCollapsed && <span className="!transition-all">{i.title === 'blinko' ? t('today') : i.title === 'notes' ? t('all-notes') : t(i.title)}</span>}
              </Link>
          ))}
          {!base.isSidebarCollapsed && extraRoutes.map(route => (
            <Link
              key={route.title}
              to={route.href}
              data-keepmemo-extra-route={route.title}
              onClick={() => {
                onItemClick?.();
              }}
              className="flex items-center gap-2 group keepmemo-extra-route"
            >
              <Icon icon={route.icon} width="20" height="20" />
              <span>{route.label}</span>
              {route.title === 'AI' && <span className="keepmemo-new-badge">NEW</span>}
            </Link>
          ))}
          {!base.isSidebarCollapsed && secondaryRoutes.length > 0 && (
            <>
              <button
                type="button"
                className="keepmemo-more-toggle"
                aria-expanded={showMoreRoutes || hasSecondaryRouteActive}
                onClick={() => setShowMoreRoutes(value => !value)}
              >
                <span>{t('more')}</span>
                <Icon icon={showMoreRoutes || hasSecondaryRouteActive ? 'mdi:chevron-up' : 'mdi:chevron-down'} width="16" height="16" />
              </button>
              {(showMoreRoutes || hasSecondaryRouteActive) && secondaryRoutes.map(i => (
                <Link
                  key={i.title}
                  to={i.href}
                  data-keepmemo-route={i.title}
                  onClick={() => {
                    base.currentRouter = i;
                    onItemClick?.();
                  }}
                  className={`flex items-center gap-1 group ${SideBarItem} ${base.isSideBarActive(routerInfo, i) ? '!bg-primary/10 !text-primary' : ''}`}
                >
                  <Icon className={`${base.isSidebarCollapsed ? 'mx-auto' : ''}`} icon={i.icon} width="20" height="20" />
                  <span className="!transition-all">{t(i.title)}</span>
                </Link>
              ))}
            </>
          )}
          {!base.isSidebarCollapsed && blinkoStore.tagList.value?.listTags.length != 0 && blinkoStore.tagList.value?.listTags && <TagListPanel />}
        </div>
      </ScrollShadow>

    </div>
  );
});
