-- Runtime safeguards for fixed-version Sessions and auditable execution.
ALTER TABLE skill_sessions ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;

ALTER TABLE skill_runs ADD COLUMN candidate_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE skill_runs ADD COLUMN selection_source TEXT NOT NULL DEFAULT 'rule';
ALTER TABLE skill_runs ADD COLUMN tool_call_count INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_sessions_one_open
ON skill_sessions(conversation_id, skill_id)
WHERE status IN ('active', 'waiting_user');

CREATE INDEX IF NOT EXISTS idx_skill_runs_selection_source
ON skill_runs(selection_source, created_at_ms);
