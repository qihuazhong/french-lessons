CREATE TABLE IF NOT EXISTS progress (
  user_id TEXT PRIMARY KEY,
  email TEXT,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 30-day sliding sessions (token_hash = SHA-256 hex of the bearer token).
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
