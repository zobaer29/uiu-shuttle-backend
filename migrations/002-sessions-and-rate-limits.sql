-- Additive identity metadata; existing users, credentials and trip history are unchanged.
CREATE TABLE IF NOT EXISTS auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_expiry_idx ON auth_sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions(expires_at);
CREATE TABLE IF NOT EXISTS auth_token_revocations (
  token_hash char(64) PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_token_revocations_expiry_idx ON auth_token_revocations(expires_at);
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  key char(64) PRIMARY KEY,
  hits integer NOT NULL CHECK (hits > 0),
  expires_at timestamptz NOT NULL,
  blocked_until timestamptz
);
CREATE INDEX IF NOT EXISTS rate_limit_counters_expiry_idx ON rate_limit_counters(expires_at);
GRANT SELECT, INSERT, DELETE ON auth_sessions, auth_token_revocations, rate_limit_counters TO shuttle_app;
GRANT UPDATE(revoked_at) ON auth_sessions TO shuttle_app;
GRANT UPDATE(hits, expires_at, blocked_until) ON rate_limit_counters TO shuttle_app;
