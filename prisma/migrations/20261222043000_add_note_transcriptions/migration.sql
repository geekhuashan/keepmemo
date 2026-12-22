-- CreateTable
CREATE TABLE "noteTranscription" (
    "id" SERIAL NOT NULL,
    "noteId" INTEGER NOT NULL,
    "attachmentId" INTEGER,
    "accountId" INTEGER,
    "status" VARCHAR(32) NOT NULL DEFAULT 'pending',
    "rawText" TEXT NOT NULL DEFAULT '',
    "editedText" TEXT NOT NULL DEFAULT '',
    "model" VARCHAR(255) NOT NULL DEFAULT '',
    "language" VARCHAR(32),
    "segments" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "noteTranscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "noteTranscription_noteId_attachmentId_key" ON "noteTranscription"("noteId", "attachmentId");

-- CreateIndex
CREATE INDEX "noteTranscription_noteId_idx" ON "noteTranscription"("noteId");

-- CreateIndex
CREATE INDEX "noteTranscription_accountId_idx" ON "noteTranscription"("accountId");

-- CreateIndex
CREATE INDEX "noteTranscription_status_idx" ON "noteTranscription"("status");

-- AddForeignKey
ALTER TABLE "noteTranscription" ADD CONSTRAINT "noteTranscription_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "noteTranscription" ADD CONSTRAINT "noteTranscription_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "noteTranscription" ADD CONSTRAINT "noteTranscription_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
