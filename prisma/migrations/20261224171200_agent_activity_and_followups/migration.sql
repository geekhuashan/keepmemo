-- Apply the narrower default to future connections only.
ALTER TABLE "agentConnection"
    ALTER COLUMN "taskOnly" SET DEFAULT true,
    ADD COLUMN "lastUsedAt" TIMESTAMPTZ(6);

ALTER TABLE "agentTask"
    ADD COLUMN "firstReadAt" TIMESTAMPTZ(6),
    ADD COLUMN "previousDraftId" INTEGER,
    ADD CONSTRAINT "agentTask_previousDraftId_fkey"
        FOREIGN KEY ("previousDraftId") REFERENCES "agentDraft"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "agentTask_previousDraftId_idx" ON "agentTask"("previousDraftId");
