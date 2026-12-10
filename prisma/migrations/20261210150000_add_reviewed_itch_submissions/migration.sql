CREATE TYPE "ItchEdition" AS ENUM ('demo', 'full');
CREATE TYPE "ItchSubmissionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

ALTER TABLE "games"
  ADD COLUMN "itch_project_url" VARCHAR(512),
  ADD COLUMN "itch_edition" "ItchEdition",
  ADD COLUMN "itch_catalog_only" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "games_itch_project_edition_pair"
    CHECK (("itch_project_url" IS NULL) = ("itch_edition" IS NULL));
CREATE UNIQUE INDEX "games_itch_project_url_key" ON "games" ("itch_project_url");

CREATE TABLE "itch_submissions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "project_url" VARCHAR(512) NOT NULL,
  "status" "ItchSubmissionStatus" NOT NULL DEFAULT 'PENDING',
  "game_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "itch_submissions_approval_game"
    CHECK (("status" = 'APPROVED') = ("game_id" IS NOT NULL))
);
CREATE UNIQUE INDEX "itch_submissions_project_url_key" ON "itch_submissions" ("project_url");
CREATE INDEX "itch_submissions_status_created_at_idx" ON "itch_submissions" ("status", "created_at");

CREATE TABLE "itch_submission_receipts" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "submission_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "suggested_title" VARCHAR(255) NOT NULL,
  "suggested_game_slug" VARCHAR(255),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "itch_submission_receipts_submission_id_user_id_key" ON "itch_submission_receipts" ("submission_id", "user_id");
CREATE INDEX "itch_submission_receipts_user_id_created_at_idx" ON "itch_submission_receipts" ("user_id", "created_at");

CREATE TABLE "itch_import_attempts" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "itch_import_attempts_user_id_created_at_idx" ON "itch_import_attempts" ("user_id", "created_at");
