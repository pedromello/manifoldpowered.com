CREATE TABLE "desktop_login_grants" (
    "digest" CHAR(64) NOT NULL,
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "desktop_login_grants_pkey" PRIMARY KEY ("digest")
);

CREATE INDEX "desktop_login_grants_expires_at_idx" ON "desktop_login_grants"("expires_at");
