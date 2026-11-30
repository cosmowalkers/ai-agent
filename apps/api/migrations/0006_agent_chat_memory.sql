-- Agent chat memory foundation.
-- A user has one default conversation per Agent in v1.
CREATE TABLE IF NOT EXISTS agent_conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  title TEXT,
  summary TEXT,
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  last_message_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (agent_id) REFERENCES user_agent_companions(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_conversations_user_agent_unique
ON agent_conversations(user_id, agent_id);

CREATE INDEX IF NOT EXISTS idx_agent_conversations_user_updated
ON agent_conversations(user_id, updated_at_ms);

CREATE INDEX IF NOT EXISTS idx_agent_conversations_agent_last_message
ON agent_conversations(agent_id, last_message_at_ms);

CREATE TABLE IF NOT EXISTS agent_conversation_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'failed')),
  client_message_id TEXT,
  metadata_json TEXT,
  created_at_ms INTEGER NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES agent_conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (agent_id) REFERENCES user_agent_companions(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_messages_conversation_client_id_unique
ON agent_conversation_messages(conversation_id, client_message_id)
WHERE client_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agent_messages_conversation_created
ON agent_conversation_messages(conversation_id, created_at_ms, id);

CREATE INDEX IF NOT EXISTS idx_agent_messages_user_agent_created
ON agent_conversation_messages(user_id, agent_id, created_at_ms, id);

CREATE TABLE IF NOT EXISTS agent_memories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  type TEXT NOT NULL,
  content TEXT NOT NULL,
  importance INTEGER NOT NULL DEFAULT 3
    CHECK (importance BETWEEN 1 AND 5),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'disabled', 'deleted')),
  source_message_id TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (agent_id) REFERENCES user_agent_companions(id) ON DELETE CASCADE,
  FOREIGN KEY (source_message_id)
    REFERENCES agent_conversation_messages(id)
    ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_memories_user_agent_status_importance
ON agent_memories(user_id, agent_id, status, importance, updated_at_ms);

CREATE INDEX IF NOT EXISTS idx_agent_memories_agent_source_message
ON agent_memories(agent_id, source_message_id);
