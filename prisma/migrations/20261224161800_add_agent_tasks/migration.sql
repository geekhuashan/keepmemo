-- AlterTable
ALTER TABLE "agentDraft" ADD COLUMN     "taskId" INTEGER;

-- CreateTable
CREATE TABLE "agentTask" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "connectionId" INTEGER,
    "agentName" VARCHAR(64) NOT NULL,
    "requestId" VARCHAR(128) NOT NULL,
    "instruction" TEXT NOT NULL,
    "type" "AgentDraftType" NOT NULL,
    "sourceIds" INTEGER[],
    "includeTranscripts" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(6),

    CONSTRAINT "agentTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agentTask_accountId_closedAt_createdAt_id_idx" ON "agentTask"("accountId", "closedAt", "createdAt", "id");

-- CreateIndex
CREATE INDEX "agentTask_connectionId_closedAt_createdAt_id_idx" ON "agentTask"("connectionId", "closedAt", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "agentTask_accountId_requestId_key" ON "agentTask"("accountId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "agentDraft_taskId_key" ON "agentDraft"("taskId");

-- AddForeignKey
ALTER TABLE "agentDraft" ADD CONSTRAINT "agentDraft_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "agentTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agentTask" ADD CONSTRAINT "agentTask_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agentTask" ADD CONSTRAINT "agentTask_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "agentConnection"("id") ON DELETE SET NULL ON UPDATE CASCADE;
