import { Store } from './standard/base';
import { ToastPlugin } from './module/Toast/Toast';
import { RootStore } from './root';
import { api, streamApi } from '@/lib/trpc';
import { StorageListState } from './standard/StorageListState';
import { GlobalConfig, Note } from '@shared/lib/types';
import { makeAutoObservable } from 'mobx';
import { BlinkoStore } from './blinkoStore';
import { eventBus } from '@/lib/event';
import { PromiseCall, PromisePageState, PromiseState } from './standard/PromiseState';
import { DialogStore } from './module/Dialog';
import { Image } from '@heroui/react';
import { AiTag } from '@/components/BlinkoAi/aiTag';
import i18n from '@/lib/i18n';
import { AiEmoji } from '@/components/BlinkoAi/aiEmoji';
import { StorageState } from './standard/StorageState';
import { BlinkoItem } from '@/components/BlinkoCard';
import { AiSettingStore, ModelCapabilities, AiProvider, AiModel, ProviderModel } from './aiSettingStore';


type Chat = {
  content: string;
  role: 'user' | 'system' | 'assistant';
  createAt: number;
  relationNotes?: Note[];
};

type WriteType = 'expand' | 'polish' | 'custom';
export function messageSourceIds(metadata: unknown): number[] {
  if (!metadata || typeof metadata !== 'object' || !('sourceIds' in metadata) || !Array.isArray(metadata.sourceIds)) return [];
  return metadata.sourceIds.filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 8);
}

export type AssisantMessageMetadata = {
  sourceIds?: number[];
  notes?: BlinkoItem[];
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
  fristCharDelay?: number;
};
export type ToolCall = {
  toolCallId: string;
  toolName: string;
  args: any;
};

export type ToolResult = {
  toolCallId: string;
  toolName: string;
  args: any;
  result: any;
};

export type currentMessageResult = AssisantMessageMetadata & {
  toolcall: string[];
  toolCalls: ToolCall[];
  toolResults: ToolResult[];
  content: string;
  id?: number;
};

export class AiStore implements Store {
  sid = 'AiStore';
  constructor() {
    makeAutoObservable(this);
    eventBus.on('user:clear', () => {
      this.clear();
    });
  }

  selectedProviderId = 0;
  isChatting = false;
  isAnswering = false;
  input = '';
  withRAG = new StorageState({ key: 'withRAG', value: true, default: true });
  withTools = new StorageState({ key: 'withTools', value: false, default: false });
  withOnline = new StorageState({ key: 'withOnline', value: false, default: false });
  referencesNotes: BlinkoItem[] = [];

  get selectedSourceIds() {
    return this.referencesNotes.map(note => note.id).filter((id): id is number => !!id);
  }
  currentMessageResult: currentMessageResult = {
    id: 0,
    notes: [],
    usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    fristCharDelay: 0,
    toolcall: [],
    toolCalls: [],
    toolResults: [],
    content: '',
  };

  currentConversationId = 0;
  currentConversation = new PromiseState({
    function: async () => {
      const res = await api.conversation.detail.query({ id: this.currentConversationId });
      return res;
    },
  });

  conversactionList = new PromisePageState({
    function: async ({ page, size }) => {
      const res = await api.conversation.list.query({
        page,
        size,
      });
      return res;
    },
  });

  onInputSubmit = async (isRegenerate = false, sourceIds = this.selectedSourceIds) => {
    if (this.isAnswering || !this.input.trim()) return;
    const userQuestion = this.input;
    const selection = this.referencesNotes;
    let persisted = isRegenerate;
    try {
      this.clearCurrentMessageResult();
      this.currentMessageResult.sourceIds = sourceIds;
      this.referencesNotes = [];
      this.input = '';
      this.isChatting = true;
      this.isAnswering = true;
      if (this.currentConversationId == 0) {
        const conversation = await api.conversation.create.mutate({ title: '' });
        this.currentConversationId = conversation.id;
      }

      if (this.currentConversationId != 0) {
        if (!isRegenerate) {
          await api.message.create.mutate({
            conversationId: this.currentConversationId,
            content: userQuestion,
            role: 'user',
            metadata: sourceIds.length ? { sourceIds } : "",
          });
          persisted = true;
        }

        //update conversation message list
        await this.currentConversation.call();

        const filteredChatConversation = [...(this.currentConversation.value?.messages?.slice(0, -1) || [])];
        const startTime = Date.now();
        let isFristChunk = true;
        this.currentMessageResult.fristCharDelay = 0;
        const res = await streamApi.ai.completions.mutate(
          {
            question: userQuestion,
            sourceIds,
            conversations: filteredChatConversation,
            withRAG: this.withRAG.value ?? false,
            withTools: this.withTools.value ?? false,
            withOnline: this.withOnline.value ?? false,
          },
          { signal: this.aiChatabortController.signal },
        );

        for await (const item of res) {
          if (item.chunk?.type == 'error') {
            //@ts-ignore
            const errorMessage = item.chunk?.error?.name || 'error';
            RootStore.Get(ToastPlugin).error(errorMessage);
            this.isAnswering = false;
            return;
          }
          if (item.chunk?.type == 'tool-call') {
            this.currentMessageResult.toolcall.push(`${item.chunk.toolName}`);
            // Add to new tool calls array for detailed display
            this.currentMessageResult.toolCalls.push({
              toolCallId: item.chunk.toolCallId,
              toolName: item.chunk.toolName,
              args: item.chunk.args
            });
          }
          if (item.chunk?.type == 'tool-result') {
            // Add tool result for detailed display
            this.currentMessageResult.toolResults.push({
              toolCallId: item.chunk.toolCallId,
              toolName: item.chunk.toolName,
              args: item.chunk.args,
              result: item.chunk.result
            });
          }
          if (item.chunk?.type == 'finish') {
            this.currentMessageResult.usage = item?.chunk?.usage;
          }
          if (item.notes) {
            this.currentMessageResult.notes = item.notes;
          } else {
            if (item.chunk.type == 'text-delta') {
              if (isFristChunk) {
                this.currentMessageResult.fristCharDelay = Date.now() - startTime;
                isFristChunk = false;
              }
              this.currentMessageResult.content += item.chunk.textDelta;
            }
          }
        }
        const newAssisantMessage = await api.message.create.mutate({
          conversationId: this.currentConversationId,
          content: this.currentMessageResult.content,
          role: 'assistant',
          metadata: {
            sourceIds,
            notes: this.currentMessageResult.notes,
            usage: this.currentMessageResult.usage,
            fristCharDelay: this.currentMessageResult.fristCharDelay,
          },
        });

        if (this.currentConversation.value?.messages?.length && this.currentConversation.value?.messages?.length < 3) {
          api.ai.summarizeConversationTitle.mutate({
            conversations: this.currentConversation.value?.messages ?? [],
            conversationId: this.currentConversationId,
          });
        }
        this.currentMessageResult.id = newAssisantMessage.id;
        // await this.currentConversation.call()
        this.isAnswering = false;
        // this.clearCurrentMessageResult()
      }
    } catch (error) {
      if (!persisted && !this.input.trim() && !this.referencesNotes.length) {
        this.input = userQuestion;
        this.referencesNotes = selection;
      }
      if (!error.message.includes('interrupted') && !error.message.includes('aborted') && !error.message.includes('BodyStreamBuffer was aborted')) {
        RootStore.Get(ToastPlugin).error(error.message);
      }
      this.isAnswering = false;
    }
  };

  regenerate = async (messageId: number) => {
    await api.message.delete.mutate({ id: messageId });
    await this.currentConversation.call();
    const lastMessage = this.currentConversation.value?.messages[this.currentConversation.value?.messages?.length - 1];
    this.input = lastMessage?.content ?? '';
    await this.onInputSubmit(true, messageSourceIds(lastMessage?.metadata));
  };

  editUserMessage = async (messageId: number, newContent: string) => {
    try {
      // Update the message content
      await api.message.update.mutate({
        id: messageId,
        content: newContent
      });

      // Clear all messages after this message
      await api.message.clearAfter.mutate({ id: messageId });

      // Refresh conversation
      await this.currentConversation.call();

      // Set input to the new content and regenerate AI response
      const edited = this.currentConversation.value?.messages.find(message => message.id === messageId);
      this.input = newContent;
      await this.onInputSubmit(true, messageSourceIds(edited?.metadata));
    } catch (error) {
      RootStore.Get(ToastPlugin).error(error.message);
    }
  };

  newChat = () => {
    this.currentConversationId = 0;
    this.referencesNotes = [];
    this.input = '';
    this.clearCurrentMessageResult();
    this.isChatting = false;
    this.currentConversation.call();
  };

  newChatWithSuggestion = async (prompt: string, sourceIds: number[] = []) => {
    this.isChatting = true;
    this.input = prompt;
    this.onInputSubmit(false, sourceIds);
  };

  newRoleChat = async (prompt: string) => {
    this.isChatting = true;

    if (this.currentConversationId == 0) {
      const conversation = await api.conversation.create.mutate({ title: '' });
      this.currentConversationId = conversation.id;
    }

    if (this.currentConversationId != 0) {
      await api.message.create.mutate({
        conversationId: this.currentConversationId,
        content: prompt,
        role: 'system',
        metadata: ""
      });
      await this.currentConversation.call();
    }
  };

  scrollTicker = 0;
  chatHistory = new StorageListState<Chat>({ key: 'chatHistory' });
  private aiChatabortController = new AbortController();
  private aiWriteAbortController = new AbortController();
  writingResponseText = '';
  isWriting = false;

  writeQuestion = '';
  currentWriteType: WriteType | undefined = undefined;
  isLoading = false;

  get blinko() {
    return RootStore.Get(BlinkoStore);
  }

  async writeStream(writeType: 'expand' | 'polish' | 'custom' | undefined, content: string | undefined) {
    try {
      this.currentWriteType = writeType;
      this.isLoading = true;
      this.scrollTicker++;
      this.isWriting = true;
      this.writingResponseText = '';
      const res = await streamApi.ai.writing.mutate(
        {
          question: this.writeQuestion,
          type: writeType,
          content,
        },
        { signal: this.aiWriteAbortController.signal },
      );
      for await (const item of res) {

        if (item.type == 'error') {
          const errorMessage = (item.error as any)?.name || 'ai error';
          RootStore.Get(ToastPlugin).error(errorMessage);
          this.isLoading = false;
          this.isWriting = false;
          return;
        }
        if (item.type == 'text-delta') {
          //@ts-ignore
          this.writingResponseText += item.textDelta;
        } else {
        }
        this.scrollTicker++;
      }
      this.writeQuestion = '';
      eventBus.emit('editor:focus');
      this.isLoading = false;
    } catch (error) {
      console.log('writeStream error', error);
      RootStore.Get(ToastPlugin).error(error?.message || i18n.t('ai-writing-service-connection-failed'));
      this.isLoading = false;
      this.isWriting = false;
    }
  }

  autoTag = new PromiseState({
    function: async (id: number, content: string) => {
      try {
        RootStore.Get(ToastPlugin).loading(i18n.t('thinking'));
        const res = await api.ai.autoTag.mutate({ content });
        RootStore.Get(ToastPlugin).remove();
        RootStore.Get(DialogStore).setData({
          isOpen: true,
          size: '2xl',
          title: i18n.t('ai-tag'),
          content: (
            <AiTag
              tags={res}
              onSelect={async (e, isInsertBefore) => {
                let newContent;
                if (isInsertBefore) {
                  newContent = e.join(' ') + ' \n\n' + content;
                } else {
                  newContent = content + ' \n\n' + e.join(' ');
                }
                await PromiseCall(this.blinko.upsertNote.call({ id, content: newContent }));
                RootStore.Get(DialogStore).close();
              }}
            />
          ),
        });
        return res;
      } catch (error) {
        RootStore.Get(ToastPlugin).remove();
        RootStore.Get(ToastPlugin).error(error.message);
      }
    },
  });

  autoEmoji = new PromiseState({
    function: async (id: number, content: string) => {
      try {
        RootStore.Get(ToastPlugin).loading(i18n.t('thinking'));
        const res = await api.ai.autoEmoji.mutate({ content });
        RootStore.Get(ToastPlugin).remove();
        console.log(res);
        RootStore.Get(DialogStore).setData({
          isOpen: true,
          size: 'xl',
          title: i18n.t('ai-emoji'),
          content: (
            <AiEmoji
              emojis={res}
              onSelect={async (e) => {
                await PromiseCall(api.tags.updateTagIcon.mutate({ id, icon: e }));
                RootStore.Get(DialogStore).close();
              }}
            />
          ),
        });
        return res;
      } catch (error) {
        RootStore.Get(ToastPlugin).remove();
        RootStore.Get(ToastPlugin).error(error.message);
      }
    },
  });

  clearCurrentMessageResult = () => {
    this.currentMessageResult = {
      notes: [],
      content: '',
      toolcall: [],
      toolCalls: [],
      toolResults: [],
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      fristCharDelay: 0,
      id: 0,
    };
  };

  abortAiWrite() {
    this.aiWriteAbortController.abort();
    this.aiWriteAbortController = new AbortController();
    this.isWriting = false;
  }

  async abortAiChat() {
    this.aiChatabortController.abort();
    this.aiChatabortController = new AbortController();
    this.isLoading = false;
    this.isAnswering = false;
    if (this.currentMessageResult.content.trim() != '') {
      await api.message.create.mutate({
        conversationId: this.currentConversationId,
        content: this.currentMessageResult.content,
        role: 'assistant',
        metadata: {
          notes: this.currentMessageResult.notes,
          sourceIds: this.currentMessageResult.sourceIds,
        },
      });
    }
    // Add interruption notification message
    await api.message.create.mutate({
      conversationId: this.currentConversationId,
      content: '[Request interrupted by user]',
      role: 'system',
      metadata: {},
    });
    this.clearCurrentMessageResult();
    await this.currentConversation.call();
  }



  private clear() {
    this.aiChatabortController.abort();
    this.aiChatabortController = new AbortController();
    this.abortAiWrite();
    this.currentConversationId = 0;
    this.currentConversation.setValue(null);
    this.conversactionList.reset();
    this.clearCurrentMessageResult();
    this.isAnswering = false;
    this.isChatting = false;
    this.referencesNotes = [];
    this.input = '';
    this.chatHistory.list = [];
    this.selectedProviderId = 0;
  }
}
