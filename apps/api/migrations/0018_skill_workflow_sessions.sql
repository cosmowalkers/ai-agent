-- Third-stage Workflow runtime fields.
-- SQLite cannot add a NOT NULL owner or widen the existing lifecycle checks in
-- place, so the three related tables are rebuilt while preserving their rows.

ALTER TABLE skill_artifacts RENAME TO skill_artifacts_legacy;
ALTER TABLE skill_runs RENAME TO skill_runs_legacy;
ALTER TABLE skill_sessions RENAME TO skill_sessions_legacy;

DROP INDEX IF EXISTS idx_skill_artifacts_run_created;
DROP INDEX IF EXISTS idx_skill_runs_conversation_created;
DROP INDEX IF EXISTS idx_skill_runs_skill_created;
DROP INDEX IF EXISTS idx_skill_runs_user_created;
DROP INDEX IF EXISTS idx_skill_runs_selection_source;
DROP INDEX IF EXISTS idx_skill_sessions_conversation_status;
DROP INDEX IF EXISTS idx_skill_sessions_expiry;
DROP INDEX IF EXISTS idx_skill_sessions_one_open;

CREATE TABLE skill_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES skill_definitions(id) ON DELETE CASCADE,
  skill_version TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
  chat_scope TEXT NOT NULL CHECK (chat_scope IN ('single_chat', 'group_chat')),
  binding_source TEXT NOT NULL DEFAULT 'system',
  scope_type TEXT NOT NULL DEFAULT 'conversation',
  scope_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'waiting_user', 'completed', 'cancelled', 'expired', 'failed')),
  current_step TEXT NOT NULL,
  state_json TEXT NOT NULL,
  pending_question TEXT,
  last_source_message_id TEXT,
  last_system_instruction TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  expires_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  completed_at_ms INTEGER,
  cancelled_at_ms INTEGER
);

INSERT INTO skill_sessions (
  id, user_id, skill_id, skill_version, conversation_id, chat_scope,
  binding_source, scope_type, scope_id, status, current_step, state_json,
  revision, expires_at_ms, created_at_ms, updated_at_ms
)
SELECT
  legacy.id, conversation.user_id, legacy.skill_id, legacy.skill_version,
  legacy.conversation_id, 'single_chat', 'system', 'conversation',
  legacy.conversation_id,
  CASE
    WHEN legacy.status IN ('active', 'waiting_user', 'completed', 'cancelled', 'failed')
      THEN legacy.status
    ELSE 'failed'
  END,
  legacy.current_step, legacy.state_json, legacy.revision,
  legacy.expires_at_ms, legacy.created_at_ms, legacy.updated_at_ms
FROM skill_sessions_legacy AS legacy
JOIN agent_conversations AS conversation
  ON conversation.id = legacy.conversation_id;

CREATE TABLE skill_runs (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL REFERENCES skill_definitions(id) ON DELETE CASCADE,
  skill_version TEXT NOT NULL,
  skill_kind TEXT NOT NULL DEFAULT 'prompt'
    CHECK (skill_kind IN ('prompt', 'workflow', 'tool', 'background')),
  session_id TEXT REFERENCES skill_sessions(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
  trigger TEXT NOT NULL
    CHECK (trigger IN ('explicit', 'rule', 'semantic', 'event', 'schedule', 'session')),
  selection_reason TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('selected', 'running', 'waiting_user', 'completed', 'skipped', 'cancelled', 'expired', 'failed')),
  candidate_count INTEGER NOT NULL DEFAULT 0,
  selection_source TEXT NOT NULL DEFAULT 'rule',
  latency_ms INTEGER,
  token_usage INTEGER,
  tool_call_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  metadata_json TEXT,
  created_at_ms INTEGER NOT NULL,
  completed_at_ms INTEGER
);

INSERT INTO skill_runs (
  id, skill_id, skill_version, skill_kind, session_id, user_id,
  conversation_id, trigger, selection_reason, status, candidate_count,
  selection_source, latency_ms, token_usage, tool_call_count, error_code,
  metadata_json, created_at_ms, completed_at_ms
)
SELECT
  legacy.id, legacy.skill_id, legacy.skill_version, 'prompt', legacy.session_id,
  legacy.user_id, legacy.conversation_id, legacy.trigger,
  legacy.selection_reason, legacy.status, legacy.candidate_count,
  legacy.selection_source, legacy.latency_ms, legacy.token_usage,
  legacy.tool_call_count, legacy.error_code, legacy.metadata_json,
  legacy.created_at_ms, legacy.completed_at_ms
FROM skill_runs_legacy AS legacy;

CREATE TABLE skill_artifacts (
  id TEXT PRIMARY KEY,
  skill_run_id TEXT NOT NULL REFERENCES skill_runs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  content_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

INSERT INTO skill_artifacts (
  id, skill_run_id, kind, name, content_json, created_at_ms
)
SELECT id, skill_run_id, kind, name, content_json, created_at_ms
FROM skill_artifacts_legacy;

DROP TABLE skill_artifacts_legacy;
DROP TABLE skill_runs_legacy;
DROP TABLE skill_sessions_legacy;

CREATE INDEX idx_skill_sessions_scope_status
ON skill_sessions(user_id, chat_scope, scope_type, scope_id, status, updated_at_ms);

CREATE INDEX idx_skill_sessions_expiry
ON skill_sessions(status, expires_at_ms);

CREATE UNIQUE INDEX idx_skill_sessions_one_open_scope
ON skill_sessions(user_id, chat_scope, scope_type, COALESCE(scope_id, ''))
WHERE status IN ('active', 'waiting_user');

CREATE INDEX idx_skill_sessions_conversation_status
ON skill_sessions(conversation_id, status, updated_at_ms);

CREATE INDEX idx_skill_runs_conversation_created
ON skill_runs(conversation_id, created_at_ms);

CREATE INDEX idx_skill_runs_skill_created
ON skill_runs(skill_id, created_at_ms);

CREATE INDEX idx_skill_runs_user_created
ON skill_runs(user_id, created_at_ms);

CREATE INDEX idx_skill_runs_selection_source
ON skill_runs(selection_source, created_at_ms);

CREATE INDEX idx_skill_runs_session_created
ON skill_runs(session_id, created_at_ms);

CREATE INDEX idx_skill_artifacts_run_created
ON skill_artifacts(skill_run_id, created_at_ms);
