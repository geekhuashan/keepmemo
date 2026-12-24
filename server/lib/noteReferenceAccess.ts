import type { Prisma } from '@prisma/client';

export const referencePreview = { select: { content: true, createdAt: true, updatedAt: true } } as const;

export function publicUnprotectedNote(): Prisma.notesWhereInput {
  return {
    isShare: true,
    isRecycle: false,
    sharePassword: '',
    OR: [{ shareExpiryDate: null }, { shareExpiryDate: { gt: new Date() } }],
  };
}

export function readableReferenceNote(accountId: number): Prisma.notesWhereInput {
  return {
    isRecycle: false,
    OR: [{ accountId }, { internalShares: { some: { accountId } } }],
  };
}

export function readableReferencePreviews(accountId: number) {
  const readable = readableReferenceNote(accountId);
  return {
    references: {
      where: { toNote: readable },
      orderBy: { id: 'asc' },
      select: { toNoteId: true, toNote: referencePreview },
    },
    referencedBy: {
      where: { fromNote: readable },
      orderBy: { id: 'desc' },
      select: { fromNoteId: true, fromNote: referencePreview },
    },
  } satisfies Prisma.notesInclude;
}
