-- User-owned Agent companions.
-- This migration is the parent resource for conversations and memories.
CREATE TABLE IF NOT EXISTS user_agent_companions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  handle TEXT NOT NULL,
  headline TEXT NOT NULL,
  last_active_at_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'disabled', 'deleted')),
  relationship TEXT NOT NULL,
  topic TEXT NOT NULL,
  chemistry TEXT NOT NULL,
  chemistry_label TEXT NOT NULL,
  rhythm TEXT NOT NULL,
  profile_note TEXT NOT NULL,
  image_key TEXT,
  last_assistant_message TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_agent_companions_user_handle_unique
ON user_agent_companions(user_id, handle);

CREATE INDEX IF NOT EXISTS idx_user_agent_companions_user_status_updated
ON user_agent_companions(user_id, status, updated_at_ms);

CREATE INDEX IF NOT EXISTS idx_user_agent_companions_user_last_active
ON user_agent_companions(user_id, last_active_at_ms);
