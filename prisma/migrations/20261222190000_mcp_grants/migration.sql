CREATE TABLE "mcp_grants" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "client" TEXT NOT NULL CHECK ("client" IN ('chatgpt', 'codex')),
  "binding" CHAR(64) NOT NULL,
  "transaction" CHAR(64) NOT NULL,
  "automatic" BOOLEAN NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "activated_at" TIMESTAMP(3),
  "last_used_at" TIMESTAMP(3),
  "revoked_at" TIMESTAMP(3)
);

CREATE UNIQUE INDEX "mcp_grants_binding_key" ON "mcp_grants"("binding");
CREATE UNIQUE INDEX "mcp_grants_transaction_key" ON "mcp_grants"("transaction");
CREATE INDEX "mcp_grants_user_id_client_revoked_at_idx" ON "mcp_grants"("user_id", "client", "revoked_at");
