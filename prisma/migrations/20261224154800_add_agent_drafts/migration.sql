CREATE TYPE "AgentDraftType" AS ENUM ('note', 'todo');
CREATE TYPE "AgentDraftStatus" AS ENUM ('pending', 'accepted', 'dismissed');

CREATE TABLE "agentDraft" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "originId" INTEGER NOT NULL DEFAULT 0,
    "agentName" VARCHAR(64),
    "requestId" VARCHAR(128) NOT NULL,
    "content" TEXT NOT NULL,
    "type" "AgentDraftType" NOT NULL DEFAULT 'note',
    "sourceIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "status" "AgentDraftStatus" NOT NULL DEFAULT 'pending',
    "noteId" INTEGER,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agentDraft_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agentDraft_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "agentDraft_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "notes"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "agentDraft_accountId_originId_requestId_key" ON "agentDraft"("accountId", "originId", "requestId");
CREATE UNIQUE INDEX "agentDraft_noteId_key" ON "agentDraft"("noteId");
CREATE INDEX "agentDraft_accountId_status_createdAt_id_idx" ON "agentDraft"("accountId", "status", "createdAt", "id");

CREATE TABLE "agentNoteSave" (
    "accountId" INTEGER NOT NULL,
    "requestId" VARCHAR(128) NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "noteId" INTEGER,

    CONSTRAINT "agentNoteSave_pkey" PRIMARY KEY ("accountId", "requestId"),
    CONSTRAINT "agentNoteSave_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "agentNoteSave_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "notes"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "agentNoteSave_noteId_key" ON "agentNoteSave"("noteId");
