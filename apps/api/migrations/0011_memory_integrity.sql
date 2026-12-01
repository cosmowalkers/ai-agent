-- User controls invalidate every previously started extraction.
ALTER TABLE user_agent_companions ADD COLUMN memory_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_memories ADD COLUMN normalized_key TEXT;
ALTER TABLE agent_memories ADD COLUMN correction_key TEXT;
ALTER TABLE agent_memories ADD COLUMN correction_polarity INTEGER;
ALTER TABLE agent_memories ADD COLUMN source_excerpt TEXT;
ALTER TABLE agent_memories ADD COLUMN source_created_at_ms INTEGER;
ALTER TABLE agent_memories ADD COLUMN supersedes_memory_id TEXT;
ALTER TABLE agent_memories ADD COLUMN superseded_by_memory_id TEXT;

-- Match memory-admission canonical keys without an application-defined function.
-- Fold fullwidth ASCII and ASCII case, remove whitespace and sentence punctuation.
WITH RECURSIVE folded(id, content, position, value) AS (
  SELECT id, content, 1, '' FROM agent_memories
  UNION ALL
  SELECT id, content, position + 1,
    value || CASE
      WHEN instr(
        ' ，。！？、,.!?:：；' || char(59,9,10,11,12,13,133,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279),
        CASE WHEN unicode(substr(content, position, 1)) BETWEEN 65281 AND 65374
          THEN char(unicode(substr(content, position, 1)) - 65248)
          ELSE substr(content, position, 1) END
      ) > 0 THEN ''
      ELSE lower(CASE WHEN unicode(substr(content, position, 1)) BETWEEN 65281 AND 65374
        THEN char(unicode(substr(content, position, 1)) - 65248)
        ELSE substr(content, position, 1) END)
      END
  FROM folded WHERE position <= length(content)
)
UPDATE agent_memories SET normalized_key = (
  SELECT value FROM folded WHERE folded.id = agent_memories.id AND position > length(content)
);

UPDATE agent_memories SET
  source_excerpt = (
    SELECT content FROM agent_conversation_messages
    WHERE id = agent_memories.source_message_id
      AND user_id = agent_memories.user_id AND agent_id = agent_memories.agent_id
      AND role = 'user'
  ),
  source_created_at_ms = (
    SELECT created_at_ms FROM agent_conversation_messages
    WHERE id = agent_memories.source_message_id
      AND user_id = agent_memories.user_id AND agent_id = agent_memories.agent_id
      AND role = 'user'
  );

-- Retain pre-migration duplicates as disabled history, with a deterministic winner.
UPDATE agent_memories AS older SET status = 'disabled', superseded_by_memory_id = (
  SELECT newer.id FROM agent_memories AS newer
  WHERE newer.user_id = older.user_id AND newer.agent_id = older.agent_id
    AND newer.normalized_key = older.normalized_key AND newer.status = 'active'
  ORDER BY newer.updated_at_ms DESC, newer.id DESC LIMIT 1
)
WHERE older.status = 'active' AND EXISTS (
  SELECT 1 FROM agent_memories AS newer
  WHERE newer.user_id = older.user_id AND newer.agent_id = older.agent_id
    AND newer.normalized_key = older.normalized_key AND newer.status = 'active'
    AND (newer.updated_at_ms > older.updated_at_ms OR
      (newer.updated_at_ms = older.updated_at_ms AND newer.id > older.id))
);

CREATE UNIQUE INDEX idx_agent_memories_active_normalized_unique
ON agent_memories(user_id, agent_id, normalized_key)
WHERE status = 'active' AND normalized_key IS NOT NULL;

-- Correction keys are assigned only to newly grounded, unambiguous assertions.
CREATE UNIQUE INDEX idx_agent_memories_active_correction_unique
ON agent_memories(user_id, agent_id, correction_key)
WHERE status = 'active' AND correction_key IS NOT NULL;
