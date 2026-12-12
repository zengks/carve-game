-- Accounts and progress sync (shared/account-sync-v1.json). Server-only: no anon or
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
-- Identity broker (contracts/native-broker-v1.md in carve-mobile, with the 2026-12-11 amendment).
CREATE TABLE IF NOT EXISTS carve_shared_v1.identities (
  issuer text NOT NULL,
  subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 255),
  player_id uuid NOT NULL REFERENCES carve_shared_v1.players(id),
  PRIMARY KEY (issuer, subject)
);
CREATE INDEX IF NOT EXISTS identities_player ON carve_shared_v1.identities(player_id);
CREATE TABLE IF NOT EXISTS carve_shared_v1.native_instances (
  client_id text NOT NULL, binding_hash text NOT NULL CHECK(length(binding_hash)=64),
  data jsonb NOT NULL, PRIMARY KEY(client_id, binding_hash)
);
CREATE TABLE IF NOT EXISTS carve_shared_v1.native_flow_index (
  id text PRIMARY KEY CHECK(length(id)=43), client_id text NOT NULL, binding_hash text NOT NULL,
  FOREIGN KEY(client_id, binding_hash) REFERENCES carve_shared_v1.native_instances(client_id, binding_hash)
);
-- Browser sessions: the cookie carries only a sealed session id.
CREATE TABLE IF NOT EXISTS carve_shared_v1.web_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES carve_shared_v1.players(id) ON DELETE CASCADE,
  auth_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked boolean NOT NULL DEFAULT false
);
ALTER TABLE carve_shared_v1.web_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.native_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.native_flow_index ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.sync_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE carve_shared_v1.sync_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA carve_shared_v1 FROM PUBLIC;
COMMIT;
