"use client";
import { useEffect, useRef } from 'react';
import { PromisePageState, PromiseState } from './standard/PromiseState';
import { Store } from './standard/base';
import { helper } from '@/lib/helper';
import { ToastPlugin } from './module/Toast/Toast';
import { RootStore } from './root';
import { eventBus } from '@/lib/event';
import { openLocalDrafts, type OfflineNote } from './localNoteDrafts';
import { requestId } from '@/lib/requestId';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import i18n from '@/lib/i18n';
import dayjs from '@/lib/dayjs';
import { api } from '@/lib/trpc';
import { Attachment, NoteType, type Note } from '@shared/lib/types';
import { ARCHIVE_BLINKO_TASK_NAME, DBBAK_TASK_NAME } from '@shared/lib/sharedConstant';
import { makeAutoObservable, reaction } from 'mobx';
import { UserStore } from './user';
import { BaseStore } from './baseStore';
import { useSearchParams, useLocation } from 'react-router-dom';

type filterType = {
  label: string;
  sortBy: string;
  direction: string;
}

// Interface for note upsert parameters
interface UpsertNoteParams {
  /** Note content */
  content?: string | null;
  /** Whether the note is archived */
  isArchived?: boolean;
  /** Whether the note is in recycle bin */
  isRecycle?: boolean;
  /** Note type */
  type?: NoteType;
  /** Note ID */
  id?: number;
  /** List of attachments */
  attachments?: Attachment[];
  /** Whether to refresh the list after operation */
  refresh?: boolean;
  /** Whether the note is pinned to top */
  isTop?: boolean;
  /** Whether the note is publicly shared */
  isShare?: boolean;
  /** Whether to show toast notification */
  showToast?: boolean;
  /** List of referenced note IDs */
  references?: number[];
  referenceBaselineIds?: number[];
  clearEditorOnCreate?: boolean;
  /** Creation time */
  createdAt?: Date;
  /** Last update time */
  updatedAt?: Date;
  /** Metadata */
  metadata?: any;
}

export class BlinkoStore implements Store {
  sid = 'BlinkoStore';
  noteContent = '';
  private drafts = openLocalDrafts('');

  get draftScope() {
    const user = RootStore.Get(UserStore);
    if (!user.id || !user.isLogin || user.requiresTwoFactor) return '';
    return getBlinkoEndpoint('/') + ':' + user.id;
  }

  get createContentStorage() { return this.drafts.createContent; }
  get createAttachmentsStorage() { return this.drafts.createAttachments; }
  get editContentStorage() { return this.drafts.editContent; }
  get editAttachmentsStorage() { return this.drafts.editAttachments; }

  searchText: string = '';
  isCreateMode: boolean = true
  curSelectedNote: (Note & { isOffline?: boolean }) | null = null;
  curMultiSelectIds: number[] = [];
  isMultiSelectMode: boolean = false;
  editingNoteId: number | null = null;
  fullscreenEditorNoteId: number | null = null;
  forceQuery: number = 0;
  allTagRouter = {
    title: 'total',
    href: '/?path=all',
    icon: ''
  }
  noteListFilterConfig = {
    isArchived: false as boolean | null,
    isRecycle: false,
    isShare: null as boolean | null,
    type: -1,
    tagId: null as number | null,
    withoutTag: false,
    withFile: false,
    withLink: false,
    isUseAiQuery: false,
    startDate: null as Date | null,
    endDate: null as Date | null,
    hasTodo: false
  }
  noteTypeDefault: NoteType = NoteType.BLINKO
  currentCommonFilter: filterType | null = null
  updateTicker = 0
  fullNoteList: Note[] = []

  // For global search
  globalSearchTerm!: '';
  // Will be set to true when the global search modal is opened
  isGlobalSearchOpen!: false;
  // For search results presentation
  searchResults = {
    notes: [],
    resources: [],
    settings: []
  };

  private syncingOfflineNotes = false;
  private syncingOfflineNoteId?: number;

  get offlineNotes(): OfflineNote[] {
    return this.drafts.queue.list;
  }

  get isOnline(): boolean {
    return RootStore.Get(BaseStore).isOnline;
  }

  private updateQueue(change: (notes: OfflineNote[]) => OfflineNote[]) {
    const { scope, queue } = this.drafts;
    if (!scope || scope !== this.draftScope) throw new Error(i18n.t('operation-failed'));
    // Re-read after any network wait so another tab's pending saves survive.
    const stored = JSON.parse(localStorage.getItem(queue.key) || '[]');
    if (!Array.isArray(stored)) throw new Error(i18n.t('operation-failed'));
    const notes = change(stored);
    localStorage.setItem(queue.key, JSON.stringify(notes));
    queue.list = notes;
  }

  private async getFilteredNotes(params: {
    page: number;
    size: number;
    filterConfig: any;
    offlineFilter?: (note: OfflineNote) => boolean | undefined;
  }) {
    const { page, size, filterConfig, offlineFilter = () => true } = params;
    let notes: Note[] = [];

    if (this.isOnline) {
      const queryParams = { 
        ...this.noteListFilterConfig, 
        ...filterConfig,
        searchText: this.searchText, 
        page, 
        size 
      };
      if (page === 1 && this.offlineNotes.length) await this.syncOfflineNotes();
      notes = await api.notes.list.mutate(queryParams);
    }

    const filteredOfflineNotes = this.isOnline && page > 1 ? [] : this.offlineNotes.filter(offlineFilter);
    const mergedNotes = [...filteredOfflineNotes, ...notes].map(i => ({ ...i, isExpand: false }));

    if (!this.isOnline) {
      const start = (page - 1) * size;
      const end = start + size;
      return mergedNotes.slice(start, end);
    }

    return mergedNotes;
  }

  upsertNote = new PromiseState({
    eventKey: 'upsertNote',
    function: async (params: UpsertNoteParams) => {
      const {
        id,
        refresh = true,
        showToast = true,
        clearEditorOnCreate = true,
      } = params;
      const pending = id === undefined ? undefined : this.offlineNotes.find(note => note.id === id);

      if (pending || (!this.isOnline && !id)) {
        if (pending && pending.id === this.syncingOfflineNoteId) throw new Error(i18n.t('retry'));
        const now = new Date();
        const offlineNote: OfflineNote = {
          ...pending,
          id: pending?.id ?? now.getTime(),
          accountId: Number(RootStore.Get(UserStore).id),
          requestId: requestId(),
          content: params.content ?? pending?.content ?? '',
          type: params.type ?? pending?.type,
          isArchived: params.isArchived ?? pending?.isArchived ?? false,
          isRecycle: params.isRecycle ?? pending?.isRecycle ?? false,
          attachments: params.attachments ?? pending?.attachments ?? [],
          isTop: params.isTop ?? pending?.isTop ?? false,
          isShare: params.isShare ?? pending?.isShare ?? false,
          references: params.references?.map(toNoteId => ({ toNoteId })) ?? pending?.references ?? [],
          createdAt: params.createdAt ?? pending?.createdAt ?? now,
          updatedAt: params.updatedAt ?? now,
          isOffline: true,
          pendingSync: true,
          tags: pending?.tags ?? [],
          metadata: { ...pending?.metadata, ...params.metadata },
        };

        this.updateQueue(notes => {
          if (!pending) return [...notes, offlineNote];
          const index = notes.findIndex(note => note.requestId === pending.requestId);
          if (index === -1) throw new Error(i18n.t('retry'));
          notes[index] = offlineNote;
          return notes;
        });
        if (showToast) {
          const message = i18n.t(pending ? 'update-successfully' : 'create-successfully');
          RootStore.Get(ToastPlugin).success(`${message} · ${i18n.t('offline')}`);
        }
        if (pending && refresh) this.updateTicker++;
        return offlineNote;
      }

      const res = await this.writeOnlineNote(params);
      if (!res?.id) throw new Error(i18n.t('operation-failed'));
      if (!id && clearEditorOnCreate) eventBus.emit('editor:clear')
      showToast && RootStore.Get(ToastPlugin).success(id ? i18n.t("update-successfully") : i18n.t("create-successfully"))
      refresh && this.updateTicker++
      return res
    }
  })

  private writeOnlineNote(params: UpsertNoteParams, offlineSave?: { accountId: number; requestId: string }) {
    return api.notes.upsert.mutate({
      offlineSave,
      content: params.content ?? null,
      type: params.type,
      isArchived: params.isArchived,
      isRecycle: params.isRecycle,
      id: params.id,
      attachments: params.attachments ?? [],
      isTop: params.isTop,
      isShare: params.isShare,
      references: params.references,
      referenceBaselineIds: params.id === undefined ? undefined : params.referenceBaselineIds,
      createdAt: params.createdAt ? new Date(params.createdAt) : undefined,
      updatedAt: params.updatedAt ? new Date(params.updatedAt) : undefined,
      metadata: params.metadata,
    });
  }

  shareNote = new PromiseState({
    function: async (params: { id: number, isCancel: boolean, password?: string, expireAt?: Date }) => {
      const res = await api.notes.shareNote.mutate(params)
      RootStore.Get(ToastPlugin).success(i18n.t("operation-success"))
      this.updateTicker++
      return res
    }
  })

  internalShareNote = new PromiseState({
    function: async (params: { id: number, accountIds: number[], isCancel: boolean }) => {
      const res = await api.notes.internalShareNote.mutate(params)
      RootStore.Get(ToastPlugin).success(i18n.t("operation-success"))
      this.updateTicker++
      return res
    }
  })

  getInternalSharedUsers = new PromiseState({
    function: async (id: number) => {
      return await api.notes.getInternalSharedUsers.mutate({ id })
    }
  })

  async syncOfflineNotes() {
    const drafts = this.drafts;
    if (!drafts.scope || !this.isOnline || this.syncingOfflineNotes) return;
    const accountId = Number(RootStore.Get(UserStore).id);
    this.syncingOfflineNotes = true;
    let synced = false;
    try {
      for (const id of this.offlineNotes.map(note => note.id)) {
        if (!this.isOnline || drafts !== this.drafts) break;
        const note = this.offlineNotes.find(item => item.id === id);
        if (!note?.pendingSync) continue;
        this.syncingOfflineNoteId = id;
        try {
          const result = await this.writeOnlineNote({
            ...note,
            id: undefined,
            references: note.references?.map(ref => ref.toNoteId),
          }, { accountId, requestId: note.requestId });
          if (result?.id && drafts === this.drafts) {
            this.updateQueue(notes => notes.filter(item => item.requestId !== note.requestId));
            synced = true;
          }
        } catch {
          // Keep the draft for the next refresh or edit if a source became unavailable.
        } finally {
          this.syncingOfflineNoteId = undefined;
        }
      }
    } finally {
      this.syncingOfflineNotes = false;
    }
    if (synced) this.updateTicker++;
  }

  blinkoList = new PromisePageState({
    function: async ({ page, size }) => {
      return this.getFilteredNotes({
        page,
        size,
        filterConfig: {
          type: NoteType.BLINKO,
          isArchived: false,
          isRecycle: false
        },
        offlineFilter: (note: OfflineNote) => {
          return Boolean(note.type === NoteType.BLINKO && !note.isArchived && !note.isRecycle);
        }
      });
    }
  })

  noteOnlyList = new PromisePageState({
    function: async ({ page, size }) => {
      return this.getFilteredNotes({
        page,
        size,
        filterConfig: {
          type: NoteType.NOTE,
          isArchived: false,
          isRecycle: false
        },
        offlineFilter: (note: OfflineNote) => {
          return Boolean(note.type === NoteType.NOTE && !note.isArchived && !note.isRecycle);
        }
      });
    }
  })

  todoList = new PromisePageState({
    function: async ({ page, size }) => {
      return this.getFilteredNotes({
        page,
        size,
        filterConfig: {
          type: NoteType.TODO,
          isArchived: false,
          isRecycle: false
        },
        offlineFilter: (note: OfflineNote) => {
          return Boolean(note.type === NoteType.TODO && !note.isArchived && !note.isRecycle);
        }
      });
    }
  })

  archivedList = new PromisePageState({
    function: async ({ page, size }) => {
      return this.getFilteredNotes({
        page,
        size,
        filterConfig: {
          isArchived: true,
          isRecycle: false
        },
        offlineFilter: (note: OfflineNote) => {
          return Boolean(note.isArchived && !note.isRecycle);
        }
      });
    }
  })

  trashList = new PromisePageState({
    function: async ({ page, size }) => {
      return this.getFilteredNotes({
        page,
        size,
        filterConfig: {
          isRecycle: true
        },
        offlineFilter: (note: OfflineNote) => {
          return Boolean(note.isRecycle);
        }
      });
    }
  })

  noteList = new PromisePageState({
    function: async ({ page, size, ...filterConfig }) => {
      return this.getFilteredNotes({
        page,
        size,
        filterConfig: {
          isArchived: false,
          ...filterConfig
        },
        offlineFilter: (note) => {
          // Exclude notes in recycle bin
          return !note.isRecycle;
        }
      });
    }
  })

  referenceSearchList = new PromisePageState({
    function: async ({ page, size, searchText }) => {
      return api.notes.list.mutate({ searchText, page, size, isArchived: null, isRecycle: false });
    }
  })

  userList = new PromiseState({
    function: async () => {
      return await api.users.list.query()
    }
  })

  noteDetail = new PromiseState({
    function: async ({ id }) => {
      return await api.notes.detail.mutate({ id })
    }
  })

  dailyReviewNoteList = new PromiseState({
    function: async () => {
      return await api.notes.dailyReviewNoteList.query()
    }
  })

  randomReviewNoteList = new PromiseState({
    function: async ({ limit = 30 }) => {
      return await api.notes.randomNoteList.query({ limit })
    }
  })

  resourceList = new PromisePageState({
    function: async ({ page, size, searchText, folder }) => {
      return await api.attachments.list.query({ page, size, searchText, folder })
    }
  })

  tagList = new PromiseState({
    function: async () => {
      const falttenTags = await api.tags.list.query(undefined, { context: { skipBatch: true } });
      const listTags = helper.buildHashTagTreeFromDb(falttenTags)
      let pathTags: string[] = [];
      listTags.forEach(node => {
        pathTags = pathTags.concat(helper.generateTagPaths(node));
      });
      return { falttenTags, listTags, pathTags }
    }
  })

  get showAi() {
    return true
  }

  savedHomePage() {
    const scope = this.draftScope;
    if (!scope) return;
    try {
      return localStorage.getItem(`keepmemo:${scope}:homePage`);
    } catch {
      return undefined;
    }
  }

  config = new PromiseState({
    loadingLock: false,
    function: async (): Promise<Awaited<ReturnType<typeof api.config.list.query>> | undefined> => {
      const scope = this.draftScope;
      const config = await api.config.list.query(undefined, { context: { skipBatch: true } });
      if (scope !== this.draftScope) return this.config.value;
      if (scope) {
        try {
          // Only the route preference is needed on the next cold start.
          localStorage.setItem(`keepmemo:${scope}:homePage`, config?.defaultHomePage || 'all');
        } catch {
          // A storage quota failure must not discard live configuration.
        }
      }
      return config;
    }
  })

  task = new PromiseState({
    function: async () => {
      try {
        if (RootStore.Get(UserStore).role == 'superadmin') {
          return (await api.task.list.query()) ?? [];
        }
        return []
      } catch (error) {
        return []
      }
    }
  })

  updateDBTask = new PromiseState({
    function: async (isStart) => {
      if (isStart) {
        await api.task.upsertTask.mutate({ type: 'start', task: DBBAK_TASK_NAME })
      } else {
        await api.task.upsertTask.mutate({ type: 'stop', task: DBBAK_TASK_NAME })
      }
      await this.task.call()
    }
  })
  updateArchiveTask = new PromiseState({
    function: async (isStart) => {
      if (isStart) {
        await api.task.upsertTask.mutate({ type: 'start', task: ARCHIVE_BLINKO_TASK_NAME })
      } else {
        await api.task.upsertTask.mutate({ type: 'stop', task: ARCHIVE_BLINKO_TASK_NAME })
      }
      await this.task.call()
    }
  })


  get DBTask() {
    return this.task.value?.find(i => i.name == DBBAK_TASK_NAME)
  }

  get ArchiveTask() {
    return this.task.value?.find(i => i.name == ARCHIVE_BLINKO_TASK_NAME)
  }


  listForPath(path: string | null) {
    switch (path) {
      case 'blinko': return this.blinkoList;
      case 'notes': return this.noteOnlyList;
      case 'todo': return this.todoList;
      case 'archived': return this.archivedList;
      case 'trash': return this.trashList;
      default: return this.noteList;
    }
  }

  onMultiSelectNote(id: number) {
    if (this.curMultiSelectIds.includes(id)) {
      this.curMultiSelectIds = this.curMultiSelectIds.filter(item => item !== id);
    } else {
      this.curMultiSelectIds.push(id);
    }
    if (this.curMultiSelectIds.length == 0) {
      this.isMultiSelectMode = false
    }
  }

  onMultiSelectRest() {
    this.isMultiSelectMode = false
    this.curMultiSelectIds = []
    // Fix: Remove updateTicker++ to avoid unnecessary list refresh and duplicate display
    // this.updateTicker++
  }

  firstLoad() {
    // UserStore initializes settings once. Review fetches its own deck on open.
    this.tagList.call();
    this.task.call();
  }


  async refreshData() {
    // Fix: Clear multi-select state when refreshing data to avoid stale selections
    this.curMultiSelectIds = [];
    this.isMultiSelectMode = false;

    const currentPath = new URLSearchParams(window.location.search).get('path');
    this.listForPath(currentPath).resetAndCall({});
    if (!this.isOnline) return;
    this.tagList.call();
    this.config.call();
    this.dailyReviewNoteList.call();
  }

  private switchAccount(scope: string) {
    this.drafts = openLocalDrafts(scope);
    this.noteContent = '';
    this.curSelectedNote = null;
    this.onMultiSelectRest();
    this.searchText = '';
    this.fullNoteList = [];
    this.searchResults = { notes: [], resources: [], settings: [] };
    for (const list of [this.noteList, this.blinkoList, this.todoList, this.noteOnlyList, this.trashList,
      this.archivedList, this.referenceSearchList, this.resourceList]) list.reset();
    this.tagList.setValue(null);
    this.config.setValue(null);
    this.noteDetail.setValue(null);
    this.dailyReviewNoteList.setValue([]);
    this.randomReviewNoteList.setValue([]);
  }

  use() {
    useEffect(() => {
      if (this.isOnline && this.draftScope && this.offlineNotes.length) void this.syncOfflineNotes();
    }, [this.isOnline, this.draftScope]);

    useEffect(() => {
      const onStorage = (event: StorageEvent) => {
        if (event.key !== this.drafts.queue.key) return;
        this.drafts.queue.load();
        this.updateTicker++;
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    }, []);

    useEffect(() => {
      if (this.isOnline && this.draftScope) this.firstLoad();
    }, [this.isOnline, this.draftScope]);

    useEffect(() => {
      if (this.updateTicker == 0) return
      this.refreshData()
    }, [this.updateTicker])
  }

  useQuery() {
    const [searchParams] = useSearchParams();
    const location = useLocation();
    const wasOnline = useRef(this.isOnline);
    useEffect(() => {
      // Rehydrate an offline first page on reconnect. Going offline should
      // leave the already visible notes in place.
      if (!wasOnline.current && this.isOnline) this.forceQuery++;
      wasOnline.current = this.isOnline;
    }, [this.isOnline]);

    useEffect(() => {
      const path = searchParams.get('path');
      const tagId = Number(searchParams.get('tagId'));
      const start = searchParams.get('from');
      const end = searchParams.get('to') || start;
      const type = path === 'notes' ? NoteType.NOTE
        : path === 'todo' ? NoteType.TODO
        : path === 'blinko' ? NoteType.BLINKO : -1;
      const validDates = start && end && dayjs(start).isValid() && dayjs(end).isValid();
      this.noteTypeDefault = type === -1 ? NoteType.BLINKO : type;
      this.searchText = searchParams.get('searchText') || '';
      this.noteListFilterConfig = {
        type,
        isArchived: path === 'archived',
        isRecycle: path === 'trash',
        isShare: searchParams.has('isShare') ? true : null,
        tagId: Number.isSafeInteger(tagId) && tagId > 0 ? tagId : null,
        withoutTag: searchParams.has('withoutTag'),
        withFile: searchParams.has('withFile'),
        withLink: searchParams.has('withLink'),
        hasTodo: searchParams.has('hasTodo'),
        isUseAiQuery: false,
        startDate: validDates ? dayjs(start).startOf('day').toDate() : null,
        endDate: validDates ? dayjs(end).endOf('day').toDate() : null,
      };
      this.onMultiSelectRest();
      // The first request must already include the new search, tag and local dates.
      this.listForPath(path).resetAndCall({});
    }, [this.forceQuery, location.pathname, searchParams])
  }

  excludeEmbeddingTagId: number | null = null;

  setExcludeEmbeddingTagId(tagId: number | null) {
    this.excludeEmbeddingTagId = tagId;
  }

  settingsSearchText: string = '';
  constructor() {
    makeAutoObservable(this)
    reaction(() => this.draftScope, scope => this.switchAccount(scope), { fireImmediately: true });
  }

  removeCreateAttachments(file: { name: string, }) {
    this.createAttachmentsStorage.removeByFind(f => f.name === file.name);
    this.updateTicker++;
  }

}
