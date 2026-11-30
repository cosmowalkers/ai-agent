-- Optional operator/Agent-authored style and stricter boundary preferences.
-- These cannot override the platform safety policy.
ALTER TABLE user_agent_companions ADD COLUMN default_prompt TEXT;
ALTER TABLE user_agent_companions ADD COLUMN guardrails_prompt TEXT;
