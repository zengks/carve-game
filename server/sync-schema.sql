-- Account progress sync (shared/account-sync-v1.json). Server-only: no anon or
-- authenticated privileges; the trusted server connection bypasses RLS and
-- scopes every query by player_id. players matches the parked broker schema.
BEGIN;
CREATE SCHEMA IF NOT EXISTS carve_shared_v1;
REVOKE ALL ON SCHEMA carve_shared_v1 FROM PUBLIC;
CREATE TABLE IF NOT EXISTS carve_shared_v1.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_key text UNIQUE CHECK(length(scope_key)=64)
);
CREATE TABLE IF NOT EXISTS carve_shared_v1.sync_snapshots (
  player_id uuid NOT NULL REFERENCES carve_shared_v1.players(id) ON DELETE CASCADE,
  course integer NOT NULL,
  revision integer NOT NULL CHECK(revision > 0),
  state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(player_id, course)
);
CREATE TABLE IF NOT EXISTS carve_shared_v1.sync_events (
  player_id uuid NOT NULL REFERENCES carve_shared_v1.players(id) ON DELETE CASCADE,
  course integer NOT NULL,
  event_id text NOT NULL CHECK(length(event_id) BETWEEN 1 AND 168),
  revision integer NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(player_id, course, event_id)
);
ALTER TABLE carve_shared_v1.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.sync_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.sync_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA carve_shared_v1 FROM PUBLIC;
COMMIT;
