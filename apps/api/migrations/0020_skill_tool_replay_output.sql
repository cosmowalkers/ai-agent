-- Persist the sanitized Tool instruction so a completed idempotent replay can
-- return the original result without invoking the Handler again.
ALTER TABLE skill_tool_executions ADD COLUMN output_json TEXT;
