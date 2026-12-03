-- Fourth-stage controlled Tool and Background execution.
ALTER TABLE skill_permission_grants ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE skill_permission_grants ADD COLUMN user_id TEXT;
ALTER TABLE skill_permission_grants ADD COLUMN granted_at_ms INTEGER;
ALTER TABLE skill_permission_grants ADD COLUMN revoked_at_ms INTEGER;
ALTER TABLE skill_permission_grants ADD COLUMN updated_at_ms INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_permission_grants_active_unique
ON skill_permission_grants(skill_id, permission, scope_type, COALESCE(scope_id, ''))
WHERE status = 'active';

CREATE TABLE IF NOT EXISTS skill_tool_executions (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  skill_version TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  source_message_id TEXT,
  idempotency_key TEXT NOT NULL,
  input_digest TEXT NOT NULL,
  status TEXT NOT NULL,
  error_code TEXT,
  latency_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  completed_at_ms INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_tool_executions_idempotency_unique
ON skill_tool_executions(user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_skill_tool_executions_user_created
ON skill_tool_executions(user_id, created_at_ms);

CREATE TABLE IF NOT EXISTS skill_audit_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  skill_version TEXT NOT NULL,
  action TEXT NOT NULL,
  decision TEXT NOT NULL,
  scope_type TEXT,
  scope_id TEXT,
  target_id TEXT,
  metadata_json TEXT,
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skill_audit_events_user_created
ON skill_audit_events(user_id, created_at_ms);
CREATE INDEX IF NOT EXISTS idx_skill_audit_events_skill_created
ON skill_audit_events(skill_id, created_at_ms);

CREATE TABLE IF NOT EXISTS skill_background_jobs (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  skill_version TEXT NOT NULL,
  user_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  permission_grant_id TEXT,
  status TEXT NOT NULL,
  scheduled_at_ms INTEGER NOT NULL,
  next_attempt_at_ms INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  lease_until_ms INTEGER,
  last_error_code TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  completed_at_ms INTEGER,
  cancelled_at_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_skill_background_jobs_due
ON skill_background_jobs(status, next_attempt_at_ms);
CREATE INDEX IF NOT EXISTS idx_skill_background_jobs_user_updated
ON skill_background_jobs(user_id, updated_at_ms);
