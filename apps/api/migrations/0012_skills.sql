-- Skill control plane and runtime audit records.
-- Built-in Skill implementations remain in the Worker bundle. Database values
-- are only published indexes, bindings, state and records. They never become
-- executable code.
CREATE TABLE IF NOT EXISTS skill_definitions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('prompt', 'workflow', 'tool', 'background')),
  owner TEXT NOT NULL CHECK (owner IN ('system', 'user', 'organization')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'deprecated', 'disabled')),
  current_version TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_skill_definitions_status
ON skill_definitions(status);

CREATE TABLE IF NOT EXISTS skill_versions (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  version TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  content_digest TEXT NOT NULL,
  runtime_entry TEXT NOT NULL,
  released_at_ms INTEGER NOT NULL,
  FOREIGN KEY (skill_id) REFERENCES skill_definitions(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_versions_skill_version_unique
ON skill_versions(skill_id, version);

CREATE INDEX IF NOT EXISTS idx_skill_versions_skill_released
ON skill_versions(skill_id, released_at_ms);

CREATE TABLE IF NOT EXISTS skill_bindings (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  skill_version TEXT NOT NULL DEFAULT 'latest-compatible',
  scope_type TEXT NOT NULL CHECK (scope_type IN ('system', 'user', 'agent', 'group', 'conversation')),
  scope_id TEXT,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  priority_override INTEGER,
  config_json TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (skill_id) REFERENCES skill_definitions(id) ON DELETE CASCADE
);

-- SQLite treats NULLs as distinct in a normal unique index. COALESCE keeps
-- the singleton system binding truly singleton.
CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_bindings_scope_unique
ON skill_bindings(skill_id, scope_type, COALESCE(scope_id, ''));

CREATE INDEX IF NOT EXISTS idx_skill_bindings_scope
ON skill_bindings(scope_type, scope_id, updated_at_ms);

CREATE TABLE IF NOT EXISTS skill_sessions (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  skill_version TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'waiting_user', 'completed', 'cancelled', 'failed')),
  current_step TEXT NOT NULL,
  state_json TEXT NOT NULL,
  expires_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (skill_id) REFERENCES skill_definitions(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES agent_conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_skill_sessions_conversation_status
ON skill_sessions(conversation_id, status, updated_at_ms);

CREATE INDEX IF NOT EXISTS idx_skill_sessions_expiry
ON skill_sessions(status, expires_at_ms);

CREATE TABLE IF NOT EXISTS skill_runs (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  skill_version TEXT NOT NULL,
  session_id TEXT,
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('explicit', 'rule', 'semantic', 'event', 'schedule')),
  selection_reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('selected', 'running', 'completed', 'skipped', 'failed')),
  latency_ms INTEGER,
  token_usage INTEGER,
  error_code TEXT,
  metadata_json TEXT,
  created_at_ms INTEGER NOT NULL,
  completed_at_ms INTEGER,
  FOREIGN KEY (skill_id) REFERENCES skill_definitions(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES skill_sessions(id) ON DELETE SET NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES agent_conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_skill_runs_conversation_created
ON skill_runs(conversation_id, created_at_ms);

CREATE INDEX IF NOT EXISTS idx_skill_runs_skill_created
ON skill_runs(skill_id, created_at_ms);

CREATE INDEX IF NOT EXISTS idx_skill_runs_user_created
ON skill_runs(user_id, created_at_ms);

CREATE TABLE IF NOT EXISTS skill_artifacts (
  id TEXT PRIMARY KEY,
  skill_run_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  content_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  FOREIGN KEY (skill_run_id) REFERENCES skill_runs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_skill_artifacts_run_created
ON skill_artifacts(skill_run_id, created_at_ms);

CREATE TABLE IF NOT EXISTS skill_permission_grants (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  skill_version TEXT NOT NULL,
  permission TEXT NOT NULL,
  scope_type TEXT NOT NULL,
  scope_id TEXT,
  granted_by_user_id TEXT,
  expires_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  FOREIGN KEY (skill_id) REFERENCES skill_definitions(id) ON DELETE CASCADE,
  FOREIGN KEY (granted_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_skill_permission_grants_scope
ON skill_permission_grants(skill_id, scope_type, scope_id);
