ALTER TABLE "itch_submissions"
  ADD COLUMN "metadata" JSONB,
  ADD COLUMN "proposed_edition" "ItchEdition",
  ADD COLUMN "enrichment_status" "ItchSubmissionStatus",
  ADD CONSTRAINT "itch_enrichment_requires_approved_game"
    CHECK ("enrichment_status" IS NULL OR "status" = 'APPROVED');

CREATE INDEX "itch_submissions_enrichment_status_created_at_idx"
  ON "itch_submissions" ("enrichment_status", "created_at");

ALTER TABLE "itch_submission_receipts" ADD COLUMN "enrichment" BOOLEAN NOT NULL DEFAULT false;
DROP INDEX "itch_submission_receipts_submission_id_user_id_key";
CREATE UNIQUE INDEX "itch_submission_receipts_submission_id_user_id_enrichment_key"
  ON "itch_submission_receipts" ("submission_id", "user_id", "enrichment");

CREATE TABLE "itch_project_previews" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "project_url" VARCHAR(512) NOT NULL,
  "metadata" JSONB NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "confirmed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "itch_project_previews_expires_at_idx" ON "itch_project_previews" ("expires_at");
