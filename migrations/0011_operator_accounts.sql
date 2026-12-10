-- Additive only: credential storage is separate from scores, registries and backups.
CREATE TABLE IF NOT EXISTS operator_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL UNIQUE,
  operator_name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK(kind IN ('member','team','admin')),
  state TEXT NOT NULL CHECK(state IN ('pending','active')),
  password_hash TEXT NOT NULL,
  version TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0 CHECK(must_change IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
