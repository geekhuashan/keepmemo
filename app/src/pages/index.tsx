import { Icon } from '@/components/Common/Iconify/icons';
import { BlinkoStore } from '@/store/blinkoStore';
import { hasLegacyDrafts, recoverLegacyDrafts } from '@/store/localNoteDrafts';
import { UserStore } from '@/store/user';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import { observer } from 'mobx-react-lite';
import Masonry from 'react-masonry-css';
import { useTranslation } from 'react-i18next';
import { RootStore } from '@/store';
import { BlinkoEditor } from '@/components/BlinkoEditor';
import { ScrollArea, type ScrollAreaHandles } from '@/components/Common/ScrollArea';
import { BlinkoCard } from '@/components/BlinkoCard';
import { useMediaQuery } from 'usehooks-ts';
import { BlinkoAddButton } from '@/components/BlinkoAddButton';
import { LoadingAndEmpty } from '@/components/Common/LoadingAndEmpty';
import { useSearchParams, useLocation } from 'react-router-dom';
import { useMemo, useState, useEffect, useRef } from 'react';
import dayjs from '@/lib/dayjs';
import { DndContext, closestCenter, DragOverlay } from '@dnd-kit/core';
import { useDragCard, DraggableBlinkoCard } from '@/hooks/useDragCard';

interface TodoGroup {
  displayDate: string;
  todos: any[];
}

const Home = observer(() => {
  const { t } = useTranslation();
  const isPc = useMediaQuery('(min-width: 768px)')
  const blinko = RootStore.Get(BlinkoStore)
  const [legacyDrafts] = useState(hasLegacyDrafts);
  const recover = () => {
    const account = RootStore.Get(UserStore).name;
    if (!window.confirm(t('recover-legacy-confirm', { account, server: getBlinkoEndpoint('/') }))) return;
    try {
      if (recoverLegacyDrafts(blinko.draftScope)) return window.location.reload();
      RootStore.Get(ToastPlugin).error(t('recover-legacy-busy'));
    } catch {
      RootStore.Get(ToastPlugin).error(t('operation-failed'));
    }
  };
  blinko.useQuery();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const isTodoView = searchParams.get('path') === 'todo';
  const path = searchParams.get('path');
  const showEditor = path !== 'archived' && path !== 'trash';
  const currentListState = blinko.listForPath(path);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [insertPosition, setInsertPosition] = useState<number | null>(null);
  const [isDragForbidden, setIsDragForbidden] = useState<boolean>(false);
  const scrollAreaRef = useRef<ScrollAreaHandles>(null);

  // Use drag card hook only for non-todo views
  const { localNotes, sensors, handleDragStart, handleDragEnd, handleDragOver } = useDragCard({
    notes: isTodoView ? undefined : currentListState.value,
    activeId,
    setActiveId,
    insertPosition,
    setInsertPosition,
    isDragForbidden,
    setIsDragForbidden
  });

  const todosByDate = useMemo(() => {
    if (!isTodoView || !currentListState.value) return {} as Record<string, TodoGroup>;
    const todoItems = currentListState.value;
    const groupedTodos: Record<string, TodoGroup> = {};
    todoItems.forEach(todo => {
      const date = dayjs(todo.createdAt).format('YYYY-MM-DD');
      const isToday = dayjs().isSame(dayjs(todo.createdAt), 'day');
      const isYesterday = dayjs().subtract(1, 'day').isSame(dayjs(todo.createdAt), 'day');
      let displayDate;
      if (isToday) {
        displayDate = t('today');
      } else if (isYesterday) {
        displayDate = t('yesterday');
      } else {
        displayDate = dayjs(todo.createdAt).format('MM/DD (ddd)');
      }
      if (!groupedTodos[date]) {
        groupedTodos[date] = {
          displayDate,
          todos: []
        };
      }
      groupedTodos[date].todos.push(todo);
    });
    return Object.entries(groupedTodos)
      .sort(([dateA], [dateB]) => new Date(dateB).getTime() - new Date(dateA).getTime())
      .reduce((acc, [date, data]) => {
        acc[date] = data;
        return acc;
      }, {} as Record<string, TodoGroup>);
  }, [currentListState.value, isTodoView, t]);

  // Restore scroll position when returning from editor
  useEffect(() => {
    const savedPosition = sessionStorage.getItem('restore-scroll-position');
    if (savedPosition) {
      const timer = window.setTimeout(() => {
        scrollAreaRef.current?.scrollTo(Number(savedPosition));
        sessionStorage.removeItem('restore-scroll-position');
      }, 100);
      return () => window.clearTimeout(timer);
    }
    scrollAreaRef.current?.scrollTo(0);
  }, [location.search]);

  // Flomo-style Cmd+/ (or Ctrl+/) shortcut to focus top quick composer
  useEffect(() => {
    if (!showEditor) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === '/') {
        event.preventDefault();
        scrollAreaRef.current?.scrollTo(0);
        import('@/lib/event').then(({ eventBus }) => eventBus.emit('composer:focus'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showEditor]);

  return (
    <div className="keepmemo-flomo-home">
      {legacyDrafts && blinko.draftScope && (
        <button type="button" className="text-primary text-sm py-2" onClick={recover}>
          {t('recover-legacy')}
        </button>
      )}
      {showEditor && (isPc && !blinko.config.value?.hidePcEditor ? (
        <div className="keepmemo-composer-shell">
          <BlinkoEditor mode="create" />
        </div>
      ) : (isPc || blinko.config.value?.isHiddenMobileBar) && <BlinkoAddButton />)}

      <LoadingAndEmpty
        isLoading={currentListState.isLoading && !currentListState.value?.length}
        isEmpty={currentListState.isEmpty}
        emptyMessage={location.search && location.search !== '?path=all' ? t('no-matching-notes') : t('capture-empty')}
      />

      {
        !currentListState.isEmpty &&
        <ScrollArea
          ref={scrollAreaRef}
          onRefresh={async () => { blinko.updateTicker++; }}
          onBottom={() => currentListState.callNextPage({})}
          className="keepmemo-flomo-feed">

          {isTodoView ? (
            <div className="timeline-view relative">
              {Object.entries(todosByDate).map(([date, { displayDate, todos }]) => (
                <div key={date} className="mb-6 relative">
                  <div className="flex items-center mb-2 relative z-10">
                    <div className="w-4 h-4 rounded-sm bg-primary absolute left-[4.5px] transform translate-x-[-50%]"></div>
                    <h3 className="text-base font-bold ml-5">{displayDate}</h3>
                  </div>
                  <div className="md:pl-4">
                    {todos.map(todo => (
                      <div key={todo.id} className="mb-3">
                        <BlinkoCard blinkoItem={todo} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {Object.keys(todosByDate).length === 0 && (
                <div className="text-center py-8 text-gray-500">
                  <Icon icon="mdi:clipboard-text-outline" width="48" height="48" className="mx-auto mb-2 opacity-50" />
                  <p>{t('no-data-here-well-then-time-to-write-a-note')}</p>
                </div>
              )}
            </div>
          ) : (
            <>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
              >
                <Masonry
                  breakpointCols={{
                    default: 1,
                    1280: 1,
                    768: blinko.config?.value?.smallDeviceCardColumns ? Number(blinko.config?.value?.smallDeviceCardColumns) : 1
                  }}
                  className="card-masonry-grid keepmemo-note-list"
                  columnClassName="card-masonry-grid_column">
                  {
                    localNotes?.map(i => {
                      const showInsertLine = insertPosition === i.id && activeId !== i.id;
                      return (
                        <DraggableBlinkoCard
                          key={i.id}
                          blinkoItem={i}
                          showInsertLine={showInsertLine}
                          insertPosition="top"
                          isDragForbidden={isDragForbidden && showInsertLine}
                        />
                      );
                    })
                  }
                </Masonry>
                <DragOverlay>
                  {activeId ? (
                    <div className="rotate-3 scale-105 opacity-90 max-w-sm shadow-xl">
                      <BlinkoCard
                        blinkoItem={localNotes.find(n => n.id === activeId)}
                      />
                    </div>
                  ) : null}
                </DragOverlay>
              </DndContext>
            </>
          )}

          {currentListState.isLoadAll && <div className="keepmemo-feed-end">{t('all-notes-have-been-loaded', { items: currentListState.value?.length })}</div>}
        </ScrollArea>
      }
    </div>
  );
});

export default Home;
