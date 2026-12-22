import { Icon } from '@/components/Common/Iconify/icons';
import { observer } from 'mobx-react-lite';
import { Button, ScrollShadow } from '@heroui/react';
import { RootStore } from '@/store';
import { BaseStore } from '@/store/baseStore';
import { SideBarItem } from './index';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from 'usehooks-ts';
import { UserAvatarDropdown } from '../Common/UserAvatarDropdown';
import { TagListPanel } from '../Common/TagListPanel';
import { useEffect, useState } from 'react';
import { BlinkoStore } from '@/store/blinkoStore';
import { useLocation, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { eventBus } from '@/lib/event';

interface SidebarProps {
  onItemClick?: () => void;
}

export const Sidebar = observer(({ onItemClick }: SidebarProps) => {
  const isPc = useMediaQuery('(min-width: 768px)');
  const { t } = useTranslation();
  const base = RootStore.Get(BaseStore);
  const navigate = useNavigate();
  const blinkoStore = RootStore.Get(BlinkoStore);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [isHovering, setIsHovering] = useState(false);

  const routerInfo = {
    pathname: location.pathname,
    searchParams
  };

  const primaryRoutes = base.routerList.filter(i => !i.hiddenSidebar && ['blinko', 'notes', 'todo'].includes(i.title));
  const secondaryRoutes = base.routerList.filter(i => !i.hiddenSidebar && ['analytics', 'resources', 'archived'].includes(i.title));
  const hasSecondaryRouteActive = secondaryRoutes.some(i => base.isSideBarActive(routerInfo, i));
  const [showMoreRoutes, setShowMoreRoutes] = useState(hasSecondaryRouteActive);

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
        ${!base.isDragging ? '!transition-all duration-300' : 'transition-none'} 
        group/sidebar`}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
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

      {!base.isSidebarCollapsed && (
        <div className="keepmemo-brand" aria-label="KeepMemo">
          <span className="keepmemo-brand-mark" aria-hidden="true" />
          <div>
            <div className="keepmemo-brand-name">keepmemo</div>
            <div className="keepmemo-brand-caption">{t('quick-capture')}</div>
          </div>
        </div>
      )}

      <div className={`flex items-center ${base.isSidebarCollapsed ? 'justify-center' : 'justify-between'} keepmemo-account-row`}>
        <div className={`flex w-full ${base.isSidebarCollapsed ? 'flex-col-reverse gap-2 justify-center items-center mr-2 mb-2' : 'items-center '}`}>
          {/* Mobile: Display avatar dropdown at the top */}
          <div className={`${base.isSidebarCollapsed ? 'w-full flex justify-center' : ''}`}>
            <UserAvatarDropdown onItemClick={onItemClick} collapsed={true} showOverlay={isHovering} />
          </div>

          {/* Toggle sidebar button for PC */}
          {isPc ? (
            <Button
              isIconOnly
              variant="light"
              className={`opacity-0 group-hover/sidebar:opacity-100 ml-auto ${!base.isSidebarCollapsed ? 'group-hover/sidebar:-translate-x-1 ' : 'opacity-100 translate-x-0'}`}
              onPress={base.toggleSidebar}
            >
              <Icon icon={base.isSidebarCollapsed ? 'mdi:chevron-right' : 'mdi:chevron-left'} width="20" height="20" />
            </Button>
          ) : (
            <Button
              isIconOnly
              variant="light"
              className="ml-auto"
              onPress={() => {
                navigate('/settings')
                eventBus.emit('close-sidebar')
              }}
            >
              <Icon icon="hugeicons:settings-01" width="20" height="20" />
            </Button>
          )}
        </div>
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
