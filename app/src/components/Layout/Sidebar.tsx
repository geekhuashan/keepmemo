import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { TagListPanel } from '../Common/TagListPanel';
import { useAgent } from '../Agent/context';
import { RootStore } from '@/store';
import { BaseStore } from '@/store/baseStore';
import { UserStore } from '@/store/user';
import { BlinkoStore } from '@/store/blinkoStore';
import { api } from '@/lib/trpc';
import dayjs from '@/lib/dayjs';

interface SidebarProps {
  onItemClick?: () => void;
}

type Stats = Awaited<ReturnType<typeof api.analytics.captureStats.query>>;

const Activity = observer(({ today, onItemClick }: SidebarProps & { today: string }) => {
  const { t, i18n } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const user = RootStore.Get(UserStore);
  const [params] = useSearchParams();
  const [stats, setStats] = useState<Stats>();
  const [hover, setHover] = useState('');
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    if (!user.id || !blinko.isOnline) return;
    let current = true;
    api.analytics.captureStats.query({ timeZone }).then(value => {
      if (current) setStats(value);
    }).catch(() => { if (current) setStats(undefined); });
    return () => { current = false; };
  }, [user.id, blinko.isOnline, blinko.updateTicker, today, timeZone]);

  const counts = new Map(stats?.recent.map(day => [day.date, day.count]));
  const days = Array.from({ length: 112 }, (_, index) => dayjs(today).subtract(111 - index, 'day'));
  const months = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short' });
  const tagCount = blinko.tagList.value?.pathTags.length;

  return (
    <div className="keepmemo-stats">
      <Link to="/analytics" onClick={onItemClick} className="keepmemo-stat-strip" title={t('analytics')}>
        <span><strong>{stats?.noteCount ?? '–'}</strong>{t('memo-count')}</span>
        <span><strong>{tagCount ?? '–'}</strong>{t('tags')}</span>
        <span><strong>{stats?.activeDays ?? '–'}</strong>{t('capture-days')}</span>
      </Link>
      <div className="keepmemo-activity-grid" aria-label={t('activity-calendar')} onMouseLeave={() => setHover('')}>
        {days.map(day => {
          const date = day.format('YYYY-MM-DD');
          const count = counts.get(date) || 0;
          if (!count) return <span key={date} title={date} onMouseEnter={() => setHover('')} />;
          const label = t('activity-on-day', { date, count });
          return (
            <Link key={date} to={'/?path=all&from=' + date} aria-label={label} title={label}
              data-level={Math.min(count, 4)} aria-current={params.get('from') === date ? 'date' : undefined}
              onMouseEnter={() => setHover(label)} onFocus={() => setHover(label)} onBlur={() => setHover('')}
              onClick={onItemClick} />
          );
        })}
      </div>
      <div className="keepmemo-activity-months">
        {hover || days.filter((day, index) => index === 0 || day.date() === 1 && index > 12)
          .map(day => <span key={day.format('YYYY-MM')}>{months.format(day.toDate())}</span>)}
      </div>
    </div>
  );
});

export const Sidebar = observer(({ onItemClick }: SidebarProps) => {
  const { t } = useTranslation();
  const base = RootStore.Get(BaseStore);
  const user = RootStore.Get(UserStore);
  const blinko = RootStore.Get(BlinkoStore);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const agent = useAgent();
  const [today, setToday] = useState(() => dayjs().format('YYYY-MM-DD'));
  const [more, setMore] = useState(false);
  const drawer = !!onItemClick;
  const collapsed = !drawer && base.isSidebarCollapsed;
  const routerInfo = { pathname: location.pathname, searchParams };
  const isToday = location.pathname === '/' && searchParams.get('from') === today && !searchParams.has('to');
  const extraRoutes = base.routerList.filter(route => ['AI', 'analytics', 'resources', 'archived', 'trash', 'hub'].includes(route.title));
  const titles: Record<string, string> = { AI: t('agent-chat') };
  const showReview = !blinko.config.value?.isCloseDailyReview;
  const openMore = more || extraRoutes.some(route => base.isSideBarActive(routerInfo, route));
  const accountLabel = user.nickname || user.name || '';
  const brandTitle = t('blinko', '先记着');

  useEffect(() => {
    const rollover = window.setTimeout(() => setToday(dayjs().format('YYYY-MM-DD')),
      dayjs().add(1, 'day').startOf('day').diff(dayjs()) + 200);
    return () => window.clearTimeout(rollover);
  }, [today]);

  const navItem = (key: string, href: string, icon: string, label: string, active: boolean, count?: number) => (
    <Link key={key} to={href} data-keepmemo-route={key} onClick={onItemClick} title={label}
      className="keepmemo-nav-item" aria-label={label} aria-current={active ? 'page' : undefined}>
      <Icon icon={icon} width={20} height={20} />
      {!collapsed && <span>{label}</span>}
      {!!count && !collapsed && <span className="keepmemo-counter">{count}</span>}
    </Link>
  );

  return (
    <aside style={{ width: drawer ? '100%' : base.sideBarWidth }}
      className={`keepmemo-flomo-sidebar ${drawer ? 'keepmemo-drawer-sidebar' : ''} ${collapsed ? 'keepmemo-sidebar-collapsed' : ''}`}>
      {!drawer && !collapsed && <div className="keepmemo-resize" onMouseDown={base.startResizing} />}
      <div className="keepmemo-profile">
        {collapsed ? (
          <button type="button" onClick={base.toggleSidebar} aria-label={t('expand-sidebar')} title={t('expand-sidebar')}>
            <img src="/logo.svg" alt="KeepMemo" width={32} height={32} />
          </button>
        ) : (
          <>
            <Link to="/settings" onClick={onItemClick} className="keepmemo-brand-link">
              <img src="/logo.svg" alt="KeepMemo" width={32} height={32} />
              <div className="keepmemo-brand-text">
                <strong>{brandTitle}</strong>
                {accountLabel && accountLabel !== brandTitle && accountLabel !== 'KeepMemo' && <small>{accountLabel}</small>}
              </div>
            </Link>
            <button type="button" className="keepmemo-icon" onClick={onItemClick || base.toggleSidebar}
              aria-label={drawer ? t('close') : t('collapse-sidebar')}>
              <Icon icon={drawer ? 'tabler:x' : 'tabler:chevron-left'} width={18} height={18} />
            </button>
          </>
        )}
      </div>
      <div className="keepmemo-nav-scroll">
        {!collapsed && <Activity today={today} onItemClick={onItemClick} />}
        <nav>
          {navItem('all', '/', 'ri:file-list-3-line', t('all-notes'),
            location.pathname === '/' && !isToday && !searchParams.has('tagId') && ['all', null].includes(searchParams.get('path')))}
          {navItem('today', '/?path=all&from=' + today, 'ri:calendar-check-line', t('today'), isToday)}
          {showReview && navItem('review', '/review', 'tabler:cards', t('daily-review'), location.pathname === '/review')}
          {navItem('todo', '/?path=todo', 'tabler:list-check', t('todo'), searchParams.get('path') === 'todo')}
          <button type="button" className="keepmemo-nav-item" data-keepmemo-route="agent" title={t('agent-title')}
            onClick={() => { onItemClick?.(); agent.open(); }}>
            <Icon icon="tabler:stars" width={20} height={20} />
            {!collapsed && <span>{t('agent-title')}</span>}
            {agent.pending > 0 && <span className="keepmemo-counter">{agent.pending}</span>}
          </button>
          {!collapsed && (
            <>
              <button className="keepmemo-nav-item keepmemo-more-toggle" type="button" aria-expanded={openMore}
                onClick={() => setMore(value => !value)}>
                <Icon icon="ri:more-fill" width={20} height={20} />
                <span>{t('more')}</span>
                <Icon className="ml-auto" icon={openMore ? 'mdi:chevron-up' : 'mdi:chevron-down'} width={16} height={16} />
              </button>
              {openMore && extraRoutes.map(route =>
                navItem(route.title, route.href, route.icon, titles[route.title] || t(route.title), base.isSideBarActive(routerInfo, route)))}
            </>
          )}
        </nav>
        {!collapsed && !!blinko.tagList.value?.listTags.length && <TagListPanel />}
      </div>
      <div className="keepmemo-sidebar-footer">
        {navItem('settings', '/settings', 'tabler:settings', t('settings'), location.pathname === '/settings')}
      </div>
    </aside>
  );
});
