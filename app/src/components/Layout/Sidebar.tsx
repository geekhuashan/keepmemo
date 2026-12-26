import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { useTheme } from 'next-themes';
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
    api.analytics.captureStats
      .query({ timeZone })
      .then(value => {
        if (current) setStats(value);
      })
      .catch(() => {
        if (current) setStats(undefined);
      });
    return () => {
      current = false;
    };
  }, [user.id, blinko.isOnline, blinko.updateTicker, today, timeZone]);

  const counts = new Map(stats?.recent.map(day => [day.date, day.count]));
  const days = Array.from({ length: 112 }, (_, index) => dayjs(today).subtract(111 - index, 'day'));
  const months = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short' });
  const tagCount = blinko.tagList.value?.pathTags.length;

  return (
    <div className="keepmemo-stats">
      <div className="keepmemo-activity-grid" aria-label={t('activity-calendar')} onMouseLeave={() => setHover('')}>
        {days.map(day => {
          const date = day.format('YYYY-MM-DD');
          const count = counts.get(date) || 0;
          if (!count) return <span key={date} title={date} onMouseEnter={() => setHover('')} />;
          const label = t('activity-on-day', { date, count });
          return (
            <Link
              key={date}
              to={'/?path=all&from=' + date}
              aria-label={label}
              title={label}
              data-level={Math.min(count, 4)}
              aria-current={params.get('from') === date ? 'date' : undefined}
              onMouseEnter={() => setHover(label)}
              onFocus={() => setHover(label)}
              onBlur={() => setHover('')}
              onClick={onItemClick}
            />
          );
        })}
      </div>
      <div className="keepmemo-activity-months">
        {hover ||
          days
            .filter((day, index) => index === 0 || (day.date() === 1 && index > 12))
            .map(day => <span key={day.format('YYYY-MM')}>{months.format(day.toDate())}</span>)}
      </div>
      <Link to="/analytics" onClick={onItemClick} className="keepmemo-stat-strip" title={t('analytics')}>
        <span>
          <strong>{stats?.noteCount ?? '–'}</strong>MEMO
        </span>
        <span>
          <strong>{tagCount ?? '–'}</strong>TAG
        </span>
        <span>
          <strong>{stats?.activeDays ?? '–'}</strong>DAY
        </span>
      </Link>
    </div>
  );
});

export const Sidebar = observer(({ onItemClick }: SidebarProps) => {
  const { t } = useTranslation();
  const { resolvedTheme, setTheme } = useTheme();
  const base = RootStore.Get(BaseStore);
  const user = RootStore.Get(UserStore);
  const blinko = RootStore.Get(BlinkoStore);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const agent = useAgent();
  const [today, setToday] = useState(() => dayjs().format('YYYY-MM-DD'));
  const drawer = !!onItemClick;
  const collapsed = !drawer && base.isSidebarCollapsed;
  const showReview = !blinko.config.value?.isCloseDailyReview;
  const displayName = user.nickname || user.name || t('blinko', '先记着');
  const isAllMemos =
    location.pathname === '/' &&
    !searchParams.has('tagId') &&
    !searchParams.has('from') &&
    ['all', null].includes(searchParams.get('path'));
  const isTrash = location.pathname === '/' && searchParams.get('path') === 'trash';

  useEffect(() => {
    const rollover = window.setTimeout(
      () => setToday(dayjs().format('YYYY-MM-DD')),
      dayjs().add(1, 'day').startOf('day').diff(dayjs()) + 200
    );
    return () => window.clearTimeout(rollover);
  }, [today]);

  const navItem = (key: string, href: string, icon: string, label: string, active: boolean) => (
    <Link
      key={key}
      to={href}
      data-keepmemo-route={key}
      onClick={onItemClick}
      title={label}
      className="keepmemo-nav-item"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <Icon icon={icon} width={19} height={19} />
      {!collapsed && <span>{label}</span>}
    </Link>
  );

  return (
    <aside
      style={{ width: drawer ? '100%' : base.sideBarWidth }}
      className={`keepmemo-flomo-sidebar ${drawer ? 'keepmemo-drawer-sidebar' : ''} ${collapsed ? 'keepmemo-sidebar-collapsed' : ''}`}
    >
      {!drawer && !collapsed && <div className="keepmemo-resize" onMouseDown={base.startResizing} />}
      <div className="keepmemo-profile">
        {collapsed ? (
          <button
            type="button"
            onClick={base.toggleSidebar}
            aria-label={t('expand-sidebar')}
            title={t('expand-sidebar')}
          >
            <img src="/logo.svg" alt="KeepMemo" width={30} height={30} />
          </button>
        ) : (
          <>
            <Link to="/settings" onClick={onItemClick} className="keepmemo-brand-link">
              <img src="/logo.svg" alt="KeepMemo" width={28} height={28} />
              <div className="keepmemo-brand-text">
                <strong>{displayName}</strong>
                <span className="keepmemo-pro-badge">PRO</span>
              </div>
            </Link>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                className="keepmemo-icon"
                aria-label="Toggle theme"
                title="切换明暗主题"
                onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              >
                <Icon icon={resolvedTheme === 'dark' ? 'tabler:sun' : 'tabler:moon'} width={17} height={17} />
              </button>
              <button
                type="button"
                className="keepmemo-icon"
                onClick={onItemClick || base.toggleSidebar}
                aria-label={drawer ? t('close') : t('collapse-sidebar')}
              >
                <Icon icon={drawer ? 'tabler:x' : 'tabler:layout-sidebar-left-collapse'} width={18} height={18} />
              </button>
            </div>
          </>
        )}
      </div>

      <div className="keepmemo-nav-scroll">
        {!collapsed && <Activity today={today} onItemClick={onItemClick} />}
        <nav>
          {navItem('all', '/', 'tabler:layout-grid', '全部笔记', isAllMemos)}
          {showReview && navItem('review', '/review', 'tabler:arrows-shuffle', '每日回顾', location.pathname === '/review')}
        </nav>
        {!collapsed && !!blinko.tagList.value?.listTags.length && <TagListPanel />}
      </div>

      <div className="keepmemo-sidebar-footer">
        {collapsed ? (
          <Link
            to="/settings"
            onClick={onItemClick}
            className="keepmemo-icon mx-auto"
            aria-label={t('settings')}
            title={t('settings')}
          >
            <Icon icon="tabler:settings" width={19} height={19} />
          </Link>
        ) : (
          <>
            <button
              type="button"
              className="keepmemo-icon flex-1 gap-1.5 text-xs font-medium !w-auto px-2"
              title={t('agent-title')}
              onClick={() => {
                onItemClick?.();
                agent.open();
              }}
            >
              <Icon icon="tabler:sparkles" width={16} height={16} />
              <span>AI 助手</span>
              {agent.pending > 0 && <span className="keepmemo-counter">{agent.pending}</span>}
            </button>
            <Link
              to="/?path=trash"
              onClick={onItemClick}
              className={`keepmemo-icon ${isTrash ? '!text-primary' : ''}`}
              aria-label={t('trash')}
              title={t('trash')}
            >
              <Icon icon="tabler:trash" width={17} height={17} />
            </Link>
            <Link
              to="/settings"
              onClick={onItemClick}
              className={`keepmemo-icon ${location.pathname === '/settings' ? '!text-primary' : ''}`}
              aria-label={t('settings')}
              title={t('settings')}
            >
              <Icon icon="tabler:settings" width={17} height={17} />
            </Link>
          </>
        )}
      </div>
    </aside>
  );
});
