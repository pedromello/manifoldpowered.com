BEGIN;
ALTER TABLE itch_submissions ADD COLUMN refresh_game_id TEXT,
  ADD CONSTRAINT itch_refresh_target CHECK (
    refresh_game_id IS NULL OR
    (enrichment_status IS NULL AND (game_id IS NULL OR game_id = refresh_game_id))
  );
-- Keep the original import and every reviewed revision independently addressable.
CREATE UNIQUE INDEX itch_original_project ON itch_submissions (project_url)
  WHERE refresh_game_id IS NULL;
CREATE UNIQUE INDEX itch_pending_refresh ON itch_submissions (project_url)
  WHERE refresh_game_id IS NOT NULL AND status = 'PENDING';
DROP INDEX itch_submissions_project_url_key;
COMMIT;
