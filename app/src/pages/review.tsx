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
import { NoteType } from '@shared/lib/types';
import { Icon } from '@/components/Common/Iconify/icons';
import { useTranslation } from 'react-i18next';
import { Button, Tooltip } from '@heroui/react';
import { LightningIcon, NotesIcon } from '@/components/Common/Icons';
import { PromiseCall } from '@/store/standard/PromiseState';
import { api } from '@/lib/trpc';
import { showTipsDialog } from '@/components/Common/TipsDialog';
import confetti from 'canvas-confetti';
import { useMediaQuery } from 'usehooks-ts';
import { FilesAttachmentRender } from '@/components/Common/AttachmentRender';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { BlinkoCard } from '@/components/BlinkoCard';
import { ScrollArea } from '@/components/Common/ScrollArea';
const App = observer(() => {
  const blinko = RootStore.Get(BlinkoStore)
  const agent = useAgent();
  const swiperRef = useRef<SwiperInstance | null>(null);
  const { t } = useTranslation()
  const isPc = useMediaQuery('(min-width: 768px)')
  const store = RootStore.Local(() => ({
    currentIndex: 0,
    get currentNote() {
      return store.isRandomReviewMode
        ? blinko.randomReviewNoteList.value?.[store.currentIndex] ?? null
        : blinko.dailyReviewNoteList.value?.[store.currentIndex] ?? null
    },
    isRandomReviewMode: false,
    get isBlinko() {
      return store.currentNote?.type == NoteType.BLINKO
    }
  }))

  useEffect(() => {
    if (!store.isRandomReviewMode && blinko.dailyReviewNoteList.value?.length == 0) {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6, x: isPc ? 0.6 : 0.5 }
      });
    }
  }, [blinko.dailyReviewNoteList.value?.length, store.isRandomReviewMode])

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
          className="text-sm ml-auto"
          startContent={<Icon icon="tabler:cards" width="16" height="16" />}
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
          {t('random-mode')}
        </Button>
        
        {store.isRandomReviewMode && (
          <Button
            className="ml-2 text-sm"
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
                    <time>{dayjs(i.createdAt).format('YYYY-MM-DD HH:mm')}</time>
                    <span>{t(i.type === NoteType.TODO ? 'todo' : i.type === NoteType.BLINKO ? 'quick-capture' : 'note')}</span>
                    <button type="button" className="km-text-button ml-auto swiper-no-swiping"
                      onClick={() => agent.open('organize', [i.id])}>
                      <Icon icon="tabler:stars" width={16} height={16} />{t('agent-hand-off')}
                    </button>
                  </div>
                  <div className="keepmemo-note-body">
                    <MarkdownRender content={i.content} onChange={(newContent) => {
                      i.content = newContent
                      blinko.upsertNote.call({ id: i.id, content: newContent, refresh: false })
                    }} />
                    <div className={i.attachments?.length != 0 ? 'my-2' : ''}>
                      <FilesAttachmentRender columns={2} files={i.attachments ?? []} preview />
                    </div>
                  </div>
                </SwiperSlide>
              ))
            }
          </Swiper>

          <div className="keepmemo-review-actions">
            {
              !store.isRandomReviewMode &&
              <Tooltip content={t('reviewed')}>
                <Button aria-label={t('reviewed')} onPress={async () => {
                  if (!store.currentNote) return
                  await PromiseCall(api.notes.reviewNote.mutate({ id: store.currentNote.id }))
                }} isIconOnly color='primary' startContent={<Icon icon="ci:check-all" width="24" height="24" />} />
              </Tooltip>
            }
            <Tooltip content={store.isBlinko ? t('convert-to-note') : t('convert-to-blinko')}>
              <Button isIconOnly aria-label={store.isBlinko ? t('convert-to-note') : t('convert-to-blinko')} onPress={async () => {
                const note = store.currentNote;
                if (!note) return;
                await blinko.upsertNote.call({ id: note.id, type: store.isBlinko ? NoteType.NOTE : NoteType.BLINKO })
                await api.notes.reviewNote.mutate({ id: note.id })
                await blinko.dailyReviewNoteList.call()
              }}
                color='default'
                startContent={store.isBlinko ? <NotesIcon /> : <LightningIcon />}>
              </Button>
            </Tooltip>

            <Tooltip content={t('edit')} >
              <Button onPress={async () => {
                if (!store.currentNote) return
                const note = await api.notes.detail.mutate({ id: store.currentNote.id })
                RootStore.Get(DialogStandaloneStore).setData({
                  isOpen: true,
                  onlyContent: true,
                  showOnlyContentCloseButton: true,
                  size: '4xl',
                  content: <BlinkoCard blinkoItem={note!} withoutHoverAnimation />
                })
              }} isIconOnly aria-label={t('edit')} color='default' startContent={<Icon icon="tabler:edit" width="20" height="20" />}></Button>
            </Tooltip>


            <Tooltip content={t('archive')} >
              <Button onPress={async () => {
                if (!store.currentNote) return
                await blinko.upsertNote.call({ id: store.currentNote.id, isArchived: true })
                if (store.isRandomReviewMode) await blinko.randomReviewNoteList.call({ limit: 30 })
              }} isIconOnly aria-label={t('archive')} color='default' startContent={<Icon icon="eva:archive-outline" width="20" height="20" />}></Button>
            </Tooltip>

            <Button
              onPress={() => {
                const note = store.currentNote;
                if (!note) return
                showTipsDialog({
                  title: t('confirm-to-delete'),
                  content: t('review-trash-confirm'),
                  onConfirm: async () => {
                    await PromiseCall(api.notes.trashMany.mutate({ ids: [note.id] }))
                    if (store.isRandomReviewMode) await blinko.randomReviewNoteList.call({ limit: 30 })
                    RootStore.Get(DialogStandaloneStore).close()
                  }
                })
              }} isIconOnly aria-label={t('delete')} variant="light" color='danger' startContent={<Icon icon="mingcute:delete-2-line" width="20" height="20" />}></Button>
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
