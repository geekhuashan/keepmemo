import type { Note } from '@shared/lib/types';
import { requestId } from '@/lib/requestId';
import { StorageState } from './standard/StorageState';
import { StorageListState } from './standard/StorageListState';

export interface OfflineNote extends Omit<Note, 'id' | 'references'> {
  id: number;
  requestId: string;
  isOffline: boolean;
  pendingSync: boolean;
  references: { toNoteId: number }[];
}

type DraftFile = { name: string; path: string; type: string; size: number };
type TextDraft = { content: string };

export function openLocalDrafts(scope: string) {
  const key = (name: string) => `keepmemo:${scope}:${name}`;
  return {
    scope,
    createContent: new StorageState<TextDraft>({ key: key('createModeNote'), default: { content: '' } }),
    createAttachments: new StorageListState<DraftFile>({ key: key('createModeAttachments') }),
    editContent: new StorageListState<TextDraft & { id: number }>({ key: key('editModeNotes') }),
    editAttachments: new StorageListState<DraftFile & { id: number }>({ key: key('editModeAttachments') }),
    queue: new StorageListState<OfflineNote>({ key: key('offlineNotes') }),
  };
}

const legacyKeys = ['createModeNote', 'createModeAttachments', 'editModeNotes', 'editModeAttachments', 'offlineNotes'];

function pendingEntries(prefix = '') {
  return legacyKeys.flatMap(key => {
    const raw = localStorage.getItem(prefix + key);
    if (!raw) return [];
    const value = StorageListState.safeParse(raw);
    const hasContent = key === 'createModeNote' ? value?.content?.trim() : Array.isArray(value) && value.length;
    return hasContent ? [{ key, value, raw }] : [];
  });
}

export function hasLegacyDrafts() {
  try {
    return pendingEntries().length > 0;
  } catch {
    return false;
  }
}

// Legacy clients stored no server or owner. Only recover on explicit confirmation,
// and never replace a newer draft. Complete the copy before retiring old keys.
export function recoverLegacyDrafts(scope: string) {
  const prefix = `keepmemo:${scope}:`;
  const entries = pendingEntries();
  if (!scope || !entries.length || pendingEntries(prefix).length) return false;
  const payloads = entries.map(({ key, value, raw }) => {
    if (key !== 'offlineNotes') return { key, raw };
    const notes = value.map((note: OfflineNote) => ({ ...note, requestId: requestId() }));
    return { key, raw: JSON.stringify(notes) };
  });
  try {
    for (const { key, raw } of payloads) localStorage.setItem(prefix + key, raw);
  } catch (error) {
    for (const { key, raw } of payloads) {
      if (localStorage.getItem(prefix + key) === raw) localStorage.removeItem(prefix + key);
    }
    throw error;
  }
  for (const { key, raw } of entries) {
    if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
  }
  return true;
}
