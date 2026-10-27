CREATE TABLE IF NOT EXISTS manage_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS manage_sessions_expiry_idx ON manage_sessions (expires_at);
