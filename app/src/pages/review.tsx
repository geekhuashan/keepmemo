import { useEffect, useRef } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import type { Swiper as SwiperInstance } from 'swiper';
import { useAgent } from '@/components/Agent/context';
import "swiper/css";
import "swiper/css/effect-cards";
import { EffectCards, Virtual } from 'swiper/modules';
import 'swiper/css/virtual';
import '../styles/swiper-cards.css';
import { observer } from 'mobx-react-lite';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { MarkdownRender } from '@/components/Common/MarkdownRender';
import dayjs from '@/lib/dayjs';
import { getDisplayTime } from '@/lib/helper';
import { Icon } from '@/components/Common/Iconify/icons';
import { useTranslation } from 'react-i18next';
import { Button, Dropdown, DropdownTrigger, DropdownMenu, DropdownItem } from '@heroui/react';
import { PromiseCall } from '@/store/standard/PromiseState';
import { api } from '@/lib/trpc';
import { showTipsDialog } from '@/components/Common/TipsDialog';
import { FilesAttachmentRender } from '@/components/Common/AttachmentRender';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { ReferencesContent } from '@/components/BlinkoCard/referencesContent';
import { QuoteMemoAction, ShowEditBlinkoModel, ShowShareCardModal } from '@/components/BlinkoRightClickMenu';
import { ScrollArea } from '@/components/Common/ScrollArea';
import { _ } from '@/lib/lodash';

const formatReviewTime = (createdAt: any, t: any) => {
  const dt = dayjs(createdAt);
  if (!dt.isValid()) return '';
  const diffDays = dayjs().startOf('day').diff(dt.startOf('day'), 'day');
  const display = getDisplayTime(createdAt, createdAt);
  if (diffDays <= 1) return display;
  return `${t('review-days-ago', { count: diffDays, defaultValue: `${diffDays} 天前` })} · ${dt.format('YYYY-MM-DD HH:mm')}`;
};

const App = observer(() => {
  const blinko = RootStore.Get(BlinkoStore)
  const agent = useAgent();
  const swiperRef = useRef<SwiperInstance | null>(null);
  const { t } = useTranslation()
  const store = RootStore.Local(() => ({
    currentIndex: 0,
    get currentNote() {
      return store.isRandomReviewMode
        ? blinko.randomReviewNoteList.value?.[store.currentIndex] ?? null
        : blinko.dailyReviewNoteList.value?.[store.currentIndex] ?? null
    },
    isRandomReviewMode: true,
  }))

  useEffect(() => {
    if (store.isRandomReviewMode && !blinko.randomReviewNoteList.value?.length) {
      blinko.randomReviewNoteList.call({ limit: 30 });
    }
  }, []);

  const deck = store.isRandomReviewMode ? blinko.randomReviewNoteList : blinko.dailyReviewNoteList;
  const reviewNotes = deck.value ?? [];

  useEffect(() => {
    if (store.currentIndex >= reviewNotes.length) {
      store.currentIndex = Math.max(0, reviewNotes.length - 1);
      swiperRef.current?.slideTo(store.currentIndex, 0);
    }
  }, [reviewNotes.length, store]);

  const resetDeck = () => {
    store.currentIndex = 0;
    swiperRef.current?.slideTo(0, 0);
  };

  return (
    <ScrollArea fixMobileTopBar className="keepmemo-review h-full overflow-x-hidden">
      <div className="keepmemo-review-bar">
        {!!reviewNotes.length && <>
          <button type="button" aria-label={t('previous-memo')} className="keepmemo-icon" disabled={!store.currentIndex}
            onClick={() => swiperRef.current?.slidePrev()}>
            <Icon icon="tabler:chevron-left" width={18} height={18} />
          </button>
          <span aria-live="polite">{store.currentIndex + 1} / {reviewNotes.length}</span>
          <button type="button" aria-label={t('next-memo')} className="keepmemo-icon" disabled={store.currentIndex >= reviewNotes.length - 1}
            onClick={() => swiperRef.current?.slideNext()}>
            <Icon icon="tabler:chevron-right" width={18} height={18} />
          </button>
        </>}
        <Button
          color={store.isRandomReviewMode ? "primary" : "default"}
          variant={store.isRandomReviewMode ? "solid" : "flat"}
          className={`text-sm ml-auto ${store.isRandomReviewMode ? '!text-white font-semibold' : ''}`}
          startContent={<Icon icon="tabler:arrows-shuffle" width="16" height="16" />}
          onPress={() => {
            resetDeck();
            store.isRandomReviewMode = !store.isRandomReviewMode
            if (store.isRandomReviewMode) {
              blinko.randomReviewNoteList.call({ limit: 30 })
            } else {
              blinko.dailyReviewNoteList.call()
            }
          }}
        >
          {store.isRandomReviewMode ? '随机漫步' : '今日待回顾'}
        </Button>
        
        {store.isRandomReviewMode && (
          <Button
            className="ml-2 text-sm"
            variant="flat"
            isIconOnly aria-label={t('refresh')}
            onPress={() => {
              resetDeck();
              blinko.randomReviewNoteList.call({ limit: 30 });
            }}
          >
            <Icon icon="fluent:arrow-sync-24-filled" width="16" height="16" className="hover:rotate-180 !transition-all" />
          </Button>
        )}
      </div>

      {
        reviewNotes.length != 0 && <>
          <Swiper
            onSwiper={swiper => { swiperRef.current = swiper; }}
            onSlideChange={swiper => { store.currentIndex = swiper.activeIndex; }}
            effect="cards"
            cardsEffect={{ perSlideOffset: 3, rotate: false, slideShadows: false }}
            grabCursor={true}
            modules={[EffectCards, Virtual]}
            className="keepmemo-deck"
            allowSlideNext={true}
            allowSlidePrev={true}
            touchRatio={1}
            resistance={true}
            resistanceRatio={0.5}
            centeredSlides={true}
            virtual={{
              enabled: true,
              slides: reviewNotes,
              cache: true,
              addSlidesBefore: 1,
              addSlidesAfter: 1,
            }}
          >
            {
              reviewNotes.map((i, index) => (
                <SwiperSlide key={i.id} virtualIndex={index} data-id={i.id} className="keepmemo-review-card">
                  <div className="keepmemo-review-meta">
                    <time>{formatReviewTime(i.createdAt, t)}</time>
                    <button type="button" className="km-text-button ml-auto swiper-no-swiping"
                      onClick={() => agent.open('organize', [i.id])}>
                      <Icon icon="tabler:stars" width={15} height={15} />{t('agent-hand-off')}
                    </button>
                  </div>
                  <div className="keepmemo-note-body">
                    <MarkdownRender content={i.content} onChange={(newContent) => {
                      i.content = newContent
                      blinko.upsertNote.call({ id: i.id, content: newContent, refresh: false })
                    }} />
                    <ReferencesContent blinkoItem={i} className="my-2.5" />
                    <div className={i.attachments?.length != 0 ? 'my-2' : ''}>
                      <FilesAttachmentRender columns={2} files={i.attachments ?? []} preview />
                    </div>
                  </div>
                </SwiperSlide>
              ))
            }
          </Swiper>

          <div className="keepmemo-review-actions">
            {!store.isRandomReviewMode ? (
              <Button
                color="primary"
                className="font-semibold px-4 !text-white"
                startContent={<Icon icon="tabler:check" width="18" height="18" />}
                onPress={async () => {
                  if (!store.currentNote) return;
                  await PromiseCall(api.notes.reviewNote.mutate({ id: store.currentNote.id }));
                }}
              >
                {t('reviewed-next', '已回顾')}
              </Button>
            ) : (
              <Button
                color="primary"
                className="font-semibold px-4 !text-white"
                endContent={<Icon icon="tabler:arrow-right" width="17" height="17" />}
                onPress={() => {
                  if (store.currentIndex < reviewNotes.length - 1) {
                    swiperRef.current?.slideNext();
                  } else {
                    resetDeck();
                    blinko.randomReviewNoteList.call({ limit: 30 });
                  }
                }}
              >
                换一张
              </Button>
            )}

            <Button
              variant="flat"
              startContent={<Icon icon="tabler:photo-share" width="18" height="18" />}
              onPress={() => {
                if (!store.currentNote) return;
                ShowShareCardModal(store.currentNote);
              }}
            >
              {t('share-card', '分享卡片')}
            </Button>

            <Button
              variant="flat"
              startContent={<Icon icon="tabler:edit" width="18" height="18" />}
              onPress={() => {
                if (!store.currentNote) return;
                blinko.curSelectedNote = _.cloneDeep(store.currentNote);
                ShowEditBlinkoModel('2xl', 'edit');
              }}
            >
              {t('edit')}
            </Button>

            <Dropdown>
              <DropdownTrigger>
                <Button isIconOnly variant="flat" aria-label={t('more')}>
                  <Icon icon="ri:more-fill" width="19" height="19" />
                </Button>
              </DropdownTrigger>
              <DropdownMenu aria-label={t('more')}>
                <DropdownItem
                  key="archive"
                  startContent={<Icon icon="eva:archive-outline" width="18" height="18" />}
                  onPress={async () => {
                    if (!store.currentNote) return;
                    await blinko.upsertNote.call({ id: store.currentNote.id, isArchived: true });
                    if (store.isRandomReviewMode) await blinko.randomReviewNoteList.call({ limit: 30 });
                  }}
                >
                  {t('archive')}
                </DropdownItem>
                <DropdownItem
                  key="trash"
                  className="text-danger"
                  color="danger"
                  startContent={<Icon icon="mingcute:delete-2-line" width="18" height="18" />}
                  onPress={() => {
                    const note = store.currentNote;
                    if (!note) return;
                    showTipsDialog({
                      title: t('confirm-to-delete'),
                      content: t('review-trash-confirm'),
                      onConfirm: async () => {
                        await PromiseCall(api.notes.trashMany.mutate({ ids: [note.id] }));
                        if (store.isRandomReviewMode) await blinko.randomReviewNoteList.call({ limit: 30 });
                        RootStore.Get(DialogStandaloneStore).close();
                      },
                    });
                  }}
                >
                  {t('trash')}
                </DropdownItem>
              </DropdownMenu>
            </Dropdown>
          </div>
        </>
      }

      {deck.value && !deck.loading.value && reviewNotes.length === 0 && <div className='select-none text-ignore flex items-center justify-center gap-2 w-full mt-2 md:mt-10'>
        <Icon icon="line-md:coffee-half-empty-twotone-loop" width="24" height="24" />
        <div className='text-md text-ignore font-bold'>{t(store.isRandomReviewMode ? 'no-matching-notes' : 'congratulations-youve-reviewed-everything-today')}</div>
      </div>}
    </ScrollArea>

  );
})

export default App;
