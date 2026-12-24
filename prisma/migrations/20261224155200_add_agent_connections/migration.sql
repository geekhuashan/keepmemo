CREATE TABLE "agentConnection" (
    "id" SERIAL PRIMARY KEY,
    "accountId" INTEGER NOT NULL REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "name" VARCHAR(64) NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "agentConnection_tokenHash_key" ON "agentConnection"("tokenHash");
CREATE INDEX "agentConnection_accountId_idx" ON "agentConnection"("accountId");
