import { beforeEach, expect, mock, test } from 'bun:test';
import type { Prisma } from '@prisma/client';

let notes: any[];
let files: any[];
let history: any[];
type NoteReference = { fromNoteId: number; toNoteId: number };
let references: NoteReference[];
let writes: number;
let beforeTransaction: (() => void) | undefined;
let inTransaction: boolean;
let failReferenceInsert: boolean;
const shares = [
  { noteId: 30, accountId: 1, canEdit: true },
  { noteId: 40, accountId: 1, canEdit: false },
];
const enrich = (file: any) => ({ ...file, note: notes.find(note => note.id === file.noteId) ?? null });
function matches(row: any, where: any): boolean {
  return Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === 'OR') return value.some((item: any) => matches(row, item));
    if (key === 'note') return !!row.note && matches(row.note, value);
    if (key === 'toNote') {
      const note = notes.find(note => note.id === row.toNoteId);
      return !!note && matches(note, value);
    }
    if (key === 'internalShares') return shares.some(share => share.noteId === row.id && matches(share, value.some));
    if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
    if (value && typeof value === 'object' && 'notIn' in value) return !value.notIn.includes(row[key]);
    return row[key] === value;
  });
}
const db: any = {
  notes: {
    findFirst: async ({ where }: any) => notes.find(note => matches(note, where)) ?? null,
    findUnique: async ({ where }: any) => notes.find(note => matches(note, where)) ?? null,
    create: async ({ data }: any) => {
      writes++;
      const note = { ...data, id: 100 + notes.length, createdAt: new Date(), updatedAt: new Date() };
      notes.push(note);
      return note;
    },
    update: async ({ where, data }: any) => {
      const note = notes.find(note => matches(note, where));
      if (!note) throw new Error('Note permission changed');
      writes++;
      Object.assign(note, data);
      return note;
    },
  },
  attachments: {
    findMany: async ({ where }: any) => files.map(enrich).filter(file => matches(file, where)),
    findFirst: async ({ where }: any) => files.map(enrich).find(file => matches(file, where)) ?? null,
    updateMany: async ({ where, data }: any) => {
      const selected = files.filter(file => matches(enrich(file), where));
      for (const file of selected) { writes++; Object.assign(file, data); }
      return { count: selected.length };
    },
  },
  noteHistory: {
    findFirst: async () => history.at(-1) ?? null,
    create: async ({ data }: any) => { writes++; history.push(data); return data; },
  },
  tagsToNote: { findMany: async () => [] },
  tag: { deleteMany: async () => ({ count: 0 }) },
  noteReference: {
    createMany: async ({ data, skipDuplicates }: { data: NoteReference[]; skipDuplicates: boolean }) => {
      expect(inTransaction).toBe(true);
      if (failReferenceInsert) throw new Error('Fixture reference write failed');
      const keys = data.map(ref => `${ref.fromNoteId}-${ref.toNoteId}`);
      expect(new Set(keys).size).toBe(data.length);
      for (const ref of data) {
        if (skipDuplicates && references.some(existing => matches(existing, ref))) continue;
        writes++;
        references.push(ref);
      }
    },
    deleteMany: async ({ where }: { where: Prisma.noteReferenceWhereInput }) => {
      expect(inTransaction).toBe(true);
      references = references.filter(ref => !matches(ref, where));
    },
  },
  $queryRaw: async (sql: TemplateStringsArray, ids: Prisma.Sql, accountId: number, internalShare: Prisma.Sql) => {
    expect(inTransaction).toBe(true);
    expect(sql.join('')).toContain('"isRecycle" = false');
    expect(internalShare.sql).toContain('"noteInternalShare"');
    expect(internalShare.values).toEqual([accountId]);
    return notes.filter(note => ids.values.includes(note.id) && !note.isRecycle && (
      note.accountId === accountId || shares.some(share => share.noteId === note.id && share.accountId === accountId)
    ));
  },
  $transaction: async (fn: any) => {
    beforeTransaction?.();
    beforeTransaction = undefined;
    const before = structuredClone({ notes, files, history, references });
    inTransaction = true;
    try { return await fn(db); }
    catch (error) { ({ notes, files, history, references } = before); throw error; }
    finally { inTransaction = false; }
  },
};
mock.module('../../prisma', () => ({ prisma: db }));
mock.module('../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({}) }));
mock.module('../../lib/files', () => ({ FileService: {} }));
mock.module('../../lib/helper', () => ({ SendWebhook: () => {} }));
mock.module('../../aiServer', () => ({ AiService: {} }));
mock.module('../../aiServer/aiModelFactory', () => ({ AiModelFactory: {} }));
const { noteRouter } = await import('../../routerTrpc/note');
const caller = () => noteRouter.createCaller({ id: '1', sub: '1', name: 'owner', role: 'user' } as any);
const inputFile = (path: string) => ({ path, name: 'image.png', size: 1, type: 'image/png' });
const state = () => JSON.stringify({ notes, files, history, references });

beforeEach(() => {
  notes = [
    { id: 10, accountId: 1, content: 'own note', isRecycle: false },
    { id: 20, accountId: 2, content: 'victim note', isRecycle: false },
    { id: 30, accountId: 3, content: 'shared target', isRecycle: false },
    { id: 40, accountId: 3, content: 'read-only source', isRecycle: false },
  ];
  files = [
    { id: 1, accountId: 1, noteId: null, path: '/api/file/upload.png', name: 'upload.png', size: 1, type: 'image/png' },
    { id: 2, accountId: 2, noteId: 20, path: '/api/file/victim.png', name: 'victim.png', size: 1, type: 'image/png' },
    { id: 3, accountId: null, noteId: 10, path: '/api/file/legacy.png', name: 'legacy.png', size: 1, type: 'image/png' },
    { id: 4, accountId: 3, noteId: 30, path: '/api/s3file/shared.png', name: 'shared.png', size: 1, type: 'image/png' },
    { id: 5, accountId: null, noteId: null, path: '/api/file/orphan.png', name: 'orphan.png', size: 1, type: 'image/png' },
  ];
  history = [];
  references = [];
  writes = 0;
  beforeTransaction = undefined;
  inTransaction = false;
  failReferenceInsert = false;
});

test('a capture token can create text but cannot change notes, claim uploads, share or read references', async () => {
  const { router } = await import('../../middleware');
  const client = router({ notes: noteRouter }).createCaller({
    id: '1', sub: '1', name: 'owner', role: 'superadmin', permissions: ['notes.upsert'],
  } as any);
  const before = state();
  for (const data of [{ id: 10 }, { references: [10] }, { isShare: true }, { attachments: [inputFile('/api/file/upload.png')] }]) {
    await expect(client.notes.upsert({ ...data, content: 'capture' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  }
  await expect(client.notes.detail({ id: 10 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state()).toBe(before);
  const saved = await client.notes.upsert({ content: 'plain text', type: 0 });
  expect(saved).toMatchObject({ accountId: 1, content: 'plain text', isShare: false });
});

test('a delayed offline save must still match the account at delivery', async () => {
  const offlineSave = { accountId: 2, requestId: 'f'.repeat(32) };
  await expect(caller().upsert({ content: 'pending', offlineSave })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(writes).toBe(0);
});

test.each([undefined, 10])('foreign explicit attachment is rejected before any writes (target %s)', async id => {
  const before = state();
  await expect(caller().upsert({ id, content: 'changed #tag', type: 0, attachments: [inputFile('/api/file/victim.png')] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state()).toBe(before);
  expect(writes).toBe(0);
});

test.each([undefined, 10])('foreign Markdown attachment is rejected before any writes (target %s)', async id => {
  const before = state();
  await expect(caller().upsert({ id, type: 0, content: '![victim](/api/file/victim.png) #tag' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state()).toBe(before);
  expect(writes).toBe(0);
});

test.each(['/api/file/missing.png', '/api/file/orphan.png'])('missing/unowned old upload %s cannot be claimed', async path => {
  const before = state();
  await expect(caller().upsert({ content: 'new note', type: 0, attachments: [inputFile(path)] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state()).toBe(before);
  expect(writes).toBe(0);
});

test('owner can create with own upload and update with a legacy null-account attachment', async () => {
  const created = await caller().upsert({ content: 'new note', type: 0, attachments: [inputFile('/api/file/upload.png')] });
  expect(files[0].noteId).toBe(created.id);
  await caller().upsert({ id: 10, content: 'legacy retained', attachments: [inputFile('/api/file/legacy.png')] });
  expect(files[2].noteId).toBe(10);
  expect(files[2].accountId).toBeNull();
  expect(history).toHaveLength(1);
});

test('owner can bind a legacy null-account attachment through its original note ownership', async () => {
  const created = await caller().upsert({ content: 'move my legacy attachment', type: 0, attachments: [inputFile('/api/file/legacy.png')] });
  expect(files[2].noteId).toBe(created.id);
  expect(files[2].accountId).toBeNull();
});

test('Markdown discovery canonicalizes render parameters and preserves stale URL text', async () => {
  await caller().upsert({ id: 10, content: '![own](/api/file/legacy.png?thumbnail=true#x) ![stale](/api/file/deleted.png)' });
  expect(files[2].noteId).toBe(10);
  expect(notes[0].content).toContain('/api/file/deleted.png');
  expect(history).toHaveLength(1);
});

test('Markdown render parameters cannot hide a foreign registered attachment', async () => {
  const before = state();
  await expect(caller().upsert({ content: '![victim](/api/file/victim.png?thumbnail=true#x)', type: 0 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state()).toBe(before);
  expect(writes).toBe(0);
});

test('shared editor can retain target files and attach own upload, but cannot move target files elsewhere', async () => {
  await caller().upsert({ id: 30, content: '![shared](/api/s3file/shared.png)', attachments: [inputFile('/api/file/upload.png')] });
  expect(files[0].noteId).toBe(30);
  expect(files[3].noteId).toBe(30);
  const before = state();
  await expect(caller().upsert({ id: 10, content: 'steal shared', attachments: [inputFile('/api/s3file/shared.png')] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state()).toBe(before);
});

test.each([undefined, 10])('concurrent attachment ownership/binding change rolls back note and history (target %s)', async id => {
  beforeTransaction = () => { files[0].accountId = 2; files[0].noteId = 20; };
  const originalNotes = JSON.stringify(notes);
  await expect(caller().upsert({ id, content: 'changed', type: 0, attachments: [inputFile('/api/file/upload.png')] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(JSON.stringify(notes)).toBe(originalNotes);
  expect(history).toHaveLength(0);
  expect(files[0].noteId).toBe(20);
  expect(files[0].accountId).toBe(2);
});

test('concurrent movement of a still-owned upload fails the original binding check', async () => {
  beforeTransaction = () => { files[0].noteId = 10; };
  const originalNotes = JSON.stringify(notes);
  await expect(caller().upsert({ content: 'new note', type: 0, attachments: [inputFile('/api/file/upload.png')] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(JSON.stringify(notes)).toBe(originalNotes);
  expect(files[0].noteId).toBe(10);
  expect(files[0].accountId).toBe(1);
});

test.each([undefined, 10])('note upsert rejects private foreign references before writes (target %s)', async id => {
  const before = state();
  await expect(caller().upsert({ id, content: 'edited', type: 1, references: [20] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(state()).toBe(before);
  expect(writes).toBe(0);
});

test('note upsert deduplicates owned and internally shared references', async () => {
  const { id } = await caller().upsert({ content: 'new note', type: 1, references: [10, 40, 10, 40] });
  expect(references).toEqual([{ fromNoteId: id, toNoteId: 10 }, { fromNoteId: id, toNoteId: 40 }]);
  await caller().upsert({ id, content: 'revised note', references: [40, 40] });
  expect(references).toEqual([{ fromNoteId: id, toNoteId: 40 }]);
  await caller().upsert({ id, content: 'keep references' });
  expect(references).toEqual([{ fromNoteId: id, toNoteId: 40 }]);
  await caller().upsert({ id, content: 'remove references', references: [] });
  expect(references).toEqual([]);
});

test('note upsert checks a source’s availability inside the write transaction', async () => {
  beforeTransaction = () => { notes[0].isRecycle = true; };
  await expect(caller().upsert({ content: 'new note', type: 1, references: [10] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(writes).toBe(0);
  expect(references).toEqual([]);
});

test('shared editor can remove a visible reference while preserving hidden references', async () => {
  notes.push({ id: 50, accountId: 1, content: 'trashed source', isRecycle: true });
  references = [10, 20, 40, 50].map(toNoteId => ({ fromNoteId: 30, toNoteId }));

  await caller().upsert({ id: 30, content: 'edited shared note', references: [40] });

  expect(references).toEqual([20, 40, 50].map(toNoteId => ({ fromNoteId: 30, toNoteId })));
  expect(notes.find(note => note.id === 30)?.content).toBe('edited shared note');
});

test('baseline preserves hidden, restored and concurrently added links on save and retry', async () => {
  notes.push(...[50, 51, 52, 53].map(id => ({ id, accountId: 1, content: `source ${id}`, isRecycle: id === 50 })));
  references = [10, 20, 50, 52, 53].map(toNoteId => ({ fromNoteId: 30, toNoteId }));
  beforeTransaction = () => {
    notes.find(note => note.id === 50).isRecycle = false;
    notes.find(note => note.id === 52).isRecycle = true;
    notes.find(note => note.id === 53).isRecycle = true;
    references.push({ fromNoteId: 30, toNoteId: 51 });
  };
  const input = {
    id: 30, content: 'edited shared note', references: [40, 40, 53], referenceBaselineIds: [10, 52, 53],
  };
  const expected = [20, 50, 52, 53, 51, 40].map(toNoteId => ({ fromNoteId: 30, toNoteId }));

  await caller().upsert(input);
  expect(references).toEqual(expected);
  await caller().upsert(input);
  expect(references).toEqual(expected);
  expect(history).toHaveLength(1);
});

test('reference baseline does not grant permission to add sources or to edit a shared note', async () => {
  await expect(caller().upsert({ id: 10, content: 'edit', references: [20], referenceBaselineIds: [] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await caller().upsert({ id: 10, content: 'edit', references: [20], referenceBaselineIds: [20] });
  expect(references).toEqual([]);

  references = [{ fromNoteId: 40, toNoteId: 10 }];
  const before = state();
  await expect(caller().upsert({ id: 40, content: 'edit', references: [], referenceBaselineIds: [10] })).rejects.toThrow('edit permission');
  expect(state()).toBe(before);
});

test('a failed baseline write rolls back the edit, attachment binding and reference removal', async () => {
  references = [{ fromNoteId: 30, toNoteId: 10 }];
  const input = {
    id: 30, content: 'edit', references: [40], referenceBaselineIds: [10], attachments: [inputFile('/api/file/upload.png')],
  };
  const before = state();
  failReferenceInsert = true;
  await expect(caller().upsert(input)).rejects.toThrow('Fixture reference write failed');
  expect(state()).toBe(before);

  failReferenceInsert = false;
  await caller().upsert(input);
  expect(references).toEqual([{ fromNoteId: 30, toNoteId: 40 }]);
  expect(files[0].noteId).toBe(30);
});
