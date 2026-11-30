-- Keep existing companions, conversations and memories intact.
DROP INDEX IF EXISTS idx_agent_conversations_user_agent_unique;
CREATE INDEX IF NOT EXISTS idx_agent_conversations_user_agent
ON agent_conversations(user_id, agent_id);

ALTER TABLE user_agent_companions
ADD COLUMN memory_enabled INTEGER NOT NULL DEFAULT 1
CHECK (memory_enabled IN (0, 1));

-- A short lease prevents simultaneous turns from corrupting a conversation.
ALTER TABLE agent_conversations ADD COLUMN active_turn_id TEXT;
ALTER TABLE agent_conversations ADD COLUMN active_turn_started_at_ms INTEGER;
