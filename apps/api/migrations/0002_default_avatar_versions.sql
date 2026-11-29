CREATE TABLE IF NOT EXISTS default_avatar_versions (
  id TEXT PRIMARY KEY,
  avatar_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_by_user_id TEXT,
  created_at_ms INTEGER NOT NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_default_avatar_versions_created_at_ms
ON default_avatar_versions(created_at_ms);
