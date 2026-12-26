ALTER TABLE store_follows
  ADD COLUMN alert_token TEXT,
  ADD COLUMN alert_at TIMESTAMP(3),
  ADD CONSTRAINT alert_opt_in CHECK ((alert_token IS NULL) = (alert_at IS NULL));
CREATE UNIQUE INDEX store_follows_alert_token_key ON store_follows(alert_token);

-- Login is sufficient. Consent never follows an account to another mailbox.
CREATE FUNCTION clear_outlet_alerts_on_email_change() RETURNS trigger AS $$
BEGIN
  UPDATE store_follows SET alert_token = NULL, alert_at = NULL
    WHERE user_id = NEW.id AND alert_token IS NOT NULL;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER clear_outlet_alerts AFTER UPDATE OF email ON users
  FOR EACH ROW WHEN (lower(OLD.email) IS DISTINCT FROM lower(NEW.email))
  EXECUTE FUNCTION clear_outlet_alerts_on_email_change();

CREATE TABLE outlet_alert_pilots (
  store_id TEXT PRIMARY KEY,
  slot INTEGER NOT NULL UNIQUE CHECK (slot IN (1, 2))
);

CREATE TABLE outlet_alert_suppressions (email TEXT PRIMARY KEY);
CREATE TABLE outlet_marketing_contacts (provider_id TEXT PRIMARY KEY);

CREATE TABLE outlet_broadcasts (
  id TEXT PRIMARY KEY,
  selection_id TEXT NOT NULL UNIQUE,
  revision_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  week DATE NOT NULL,
  slot INTEGER NOT NULL CHECK (slot IN (1, 2)),
  audience TEXT[] NOT NULL,
  subject TEXT NOT NULL,
  path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'submitting', 'submitted')),
  provider_id TEXT,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at TIMESTAMP(3),
  completed_at TIMESTAMP(3),
  UNIQUE (store_id, week, slot)
);
