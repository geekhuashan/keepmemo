import { observer } from 'mobx-react-lite';
import { Textarea } from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { IconButton } from '../Common/Editor/Toolbar/IconButton';
import { motion } from 'framer-motion';
import { useMediaQuery } from 'usehooks-ts';
import { api } from '@/lib/trpc';
import { AiStore } from '@/store/aiStore';
import { RootStore } from '@/store/root';
import { DialogStore } from '@/store/module/Dialog';
import { AiConversactionList } from './aiConversactionList';
import { PromiseCall } from '@/store/standard/PromiseState';
import { BlinkoSelectNote } from '../Common/BlinkoSelectNote';
import i18n from '@/lib/i18n';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '../Common/ScrollArea';
import AiSetting from '../BlinkoSettings/AiSetting/AiSetting';
import { useRef } from 'react';
import { notePreview } from '@/lib/notePreview';
import { ToastPlugin } from '@/store/module/Toast/Toast';

interface AiInputProps {
  mode?: 'card' | 'inline';
  onSubmit?: (value: string) => void;
  className?: string;
  withoutOutline?: boolean;
  disabled?: boolean;
}

const cardIcons = [
  {
    tooltip: 'new-conversation',
    icon: 'hugeicons:bubble-chat-add',
    size: 20,
    containerSize: 30,
    onClick: () => {
      RootStore.Get(AiStore).newChat();
    },
  },
  {
    tooltip: 'knowledge-base-search',
    icon: 'hugeicons:search-list-01',
    size: 20,
    containerSize: 30,
    onClick: () => {
      RootStore.Get(AiStore).withRAG.save(!RootStore.Get(AiStore).withRAG.value);
    },
    classNames: () => {
      return RootStore.Get(AiStore).withRAG.value
        ? {
          base: 'bg-primary hover:opacity-80 hover:bg-primary ',
          icon: 'text-primary-foreground font-bold',
        }
        : {
          base: 'bg-transparent text-foreground',
          icon: 'text-foreground',
        };
    },
  },
  {
    tooltip: 'online-search',
    icon: 'hugeicons:global-search',
    size: 20,
    containerSize: 30,
    onClick: () => {
      RootStore.Get(AiStore).withOnline.save(!RootStore.Get(AiStore).withOnline.value);
    },
    classNames: () => {
      return RootStore.Get(AiStore).withOnline.value
        ? {
          base: 'bg-primary hover:opacity-80 hover:bg-primary ',
          icon: 'text-primary-foreground font-bold',
        }
        : {
          base: 'bg-transparent text-foreground',
          icon: 'text-foreground',
        };
    },
  },
  {
    tooltip: 'add-tools-to-model',
    icon: 'hugeicons:ai-chemistry-02',
    size: 20,
    containerSize: 30,
    onClick: () => {
      RootStore.Get(AiStore).withTools.save(!RootStore.Get(AiStore).withTools.value);
    },
    classNames: () => {
      return RootStore.Get(AiStore).withTools.value
        ? {
          base: 'bg-primary hover:opacity-80 hover:bg-primary ',
          icon: 'text-primary-foreground font-bold',
        }
        : {
          base: 'bg-transparent text-foreground',
          icon: 'text-foreground',
        };
    },
  },
  {
    tooltip: 'clear-current-content',
    icon: 'hugeicons:delete-01',
    size: 20,
    containerSize: 30,
    isHidden: () => {
      return !RootStore.Get(AiStore).isChatting;
    },
    onClick: async () => {
      const aiStore = RootStore.Get(AiStore);
      await PromiseCall(api.conversation.clearMessages.mutate({ id: aiStore.currentConversationId }));
      await aiStore.currentConversation.call();
    },
  },
];

export const AiInput = observer(({ onSubmit, className, withoutOutline, disabled }: AiInputProps) => {
  const isPc = useMediaQuery('(min-width: 768px)');
  const aiStore = RootStore.Get(AiStore);
  const mode = aiStore.isChatting ? 'inline' : 'card';
  const { t } = useTranslation();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  
  const handleSubmit = () => {
    if (disabled || aiStore.isAnswering || !aiStore.input.trim()) return;
    if (onSubmit) {
      onSubmit(aiStore.input);
    } else {
      aiStore.onInputSubmit();
    }
    if (!isPc) textareaRef.current?.blur();
  };
  
  return (
    <div className={`w-full p-2 ${withoutOutline ? '' : 'keepmemo-chat-input'} ${className ?? ''}`}>
      {!!aiStore.referencesNotes.length && (
        <div className="flex flex-wrap gap-2 px-2 pt-1 max-h-28 overflow-y-auto">
          {aiStore.referencesNotes.map(note => (
            <button key={note.id} type="button" aria-label={t('agent-remove-source', { id: note.id })}
              className="km-chat-source"
              onClick={() => { aiStore.referencesNotes = aiStore.referencesNotes.filter(item => item.id !== note.id); }}>
              <span className="truncate">{notePreview(note.content ?? '') || t('no-content')}</span>
              <Icon icon="tabler:x" width={15} height={15} />
            </button>
          ))}
        </div>
      )}
      <div className="relative flex items-end gap-2">
        <Textarea
          className={`mt-4 mb-10`}
          data-focus-visible="false"
          autoFocus={isPc}
          value={aiStore.input}
          ref={textareaRef}
          aria-label={t('search-blinko-content-or-help-create')}
          onKeyDown={(e) => {
            // Handle Enter key press to submit input, but ignore if user is composing text (e.g. using IME)
            const isComposing = Boolean(e.isComposing || (e.nativeEvent && e.nativeEvent.isComposing));

            if (e.key === 'Enter' && !e.shiftKey && !isComposing) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          onChange={(e) => (aiStore.input = e.target.value)}
          classNames={{
            input: `!bg-transparent border-none ${mode == 'inline' ? 'min-h-[20px]' : 'min-h-[120px]'} whitespace-pre-wrap`,
            label: '!bg-transparent border-none',
            inputWrapper: '!bg-transparent border-none !shadow-none',
          }}
          minRows={mode === 'inline' ? 1 : 3}
          maxRows={isPc ? 10 : 5}
          placeholder={t('search-blinko-content-or-help-create')}
        />
        <div className="absolute bottom-3 right-0 w-full px-2 gap-1 flex justify-center items-center !transition-all">
          <>
            {cardIcons.map(
              (icon) =>
                !icon.isHidden?.() && (
                  <IconButton key={icon.tooltip} onClick={icon.onClick} tooltip={icon.tooltip} icon={icon.icon} size={icon.size} containerSize={icon.containerSize} classNames={icon.classNames?.()} />
                ),
            )}
          </>

          <BlinkoSelectNote
            onSelect={(item) => {
              if (!item.id || aiStore.selectedSourceIds.includes(item.id)) return;
              if (aiStore.referencesNotes.length >= 8) {
                RootStore.Get(ToastPlugin).error(t('agent-limit'));
                return;
              }
              aiStore.referencesNotes.push(item);
              // Restore focus after the popover restores focus to its trigger.
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            iconButton={<IconButton tooltip={'@'} icon="hugeicons:at" size={20} containerSize={30} />}
            blackList={aiStore.selectedSourceIds}
          />

          <div className="ml-auto"></div>

          <IconButton
            onClick={async () => {
              RootStore.Get(DialogStore).setData({
                isOpen: true,
                size: '2xl',
                onlyContent: true,
                title: t('settings'),
                content: (
                  <ScrollArea className="h-full md:h-[600px]" onBottom={() => { }}>
                    <AiSetting />
                  </ScrollArea>
                ),
              });
            }}
            tooltip={t('settings')}
            icon="hugeicons:settings-03"
            size={20}
            containerSize={30}
          />

          <IconButton
            onClick={async () => {
              RootStore.Get(DialogStore).setData({
                isOpen: true,
                title: t('conversation-history'),
                content: <AiConversactionList />,
              });
            }}
            tooltip={t('conversation-history')}
            icon="hugeicons:book-edit"
            size={20}
            containerSize={30}
          />

          <div className="text-ignore opacity-50 w-[2px] h-[20px] bg-desc rounded-full"></div>

          <button type="button"
            disabled={!aiStore.isAnswering && (disabled || !aiStore.input.trim())}
            aria-label={t(aiStore.isAnswering ? 'agent-stop' : 'chat-send')}
            className="keepmemo-chat-send bg-primary rounded-full p-1 group disabled:opacity-45"
            onClick={() => aiStore.isAnswering ? aiStore.abortAiChat() : handleSubmit()}
          >
            {aiStore.isAnswering ? (
              <motion.div
                animate={{ rotate: 360 }}
                transition={{
                  repeat: Infinity,
                  duration: 1.5,
                  ease: 'linear',
                }}
              >
                <Icon icon="uil:spinner-alt" width="24" height="24" className="text-primary-foreground group-hover:translate-y-[-1px] !transition-all" />
              </motion.div>
            ) : (
              <Icon icon="uil:arrow-up" width="24" height="24" className="text-primary-foreground group-hover:translate-y-[-1px] !transition-all" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
});
