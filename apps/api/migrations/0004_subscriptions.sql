-- Subscription plans define reusable entitlement templates.
CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled', 'deleted')),
  agent_limit INTEGER NOT NULL CHECK (agent_limit >= 0),
  supports_group_chat INTEGER NOT NULL DEFAULT 0 CHECK (supports_group_chat IN (0, 1)),
  supports_multi_agent INTEGER NOT NULL DEFAULT 0 CHECK (supports_multi_agent IN (0, 1)),
  supports_discovery INTEGER NOT NULL DEFAULT 0 CHECK (supports_discovery IN (0, 1)),
  price_minor INTEGER NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'CNY',
  billing_interval TEXT NOT NULL DEFAULT 'monthly'
    CHECK (billing_interval IN ('monthly', 'yearly', 'one_time')),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  disabled_at_ms INTEGER,
  deleted_at_ms INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_plans_code_unique
ON subscription_plans(code);

CREATE INDEX IF NOT EXISTS idx_subscription_plans_status
ON subscription_plans(status);

-- A user can keep many revoked subscriptions, but only one active subscription.
CREATE TABLE IF NOT EXISTS user_subscription_bindings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  source TEXT NOT NULL CHECK (
    source IN ('payment', 'admin_grant', 'trial', 'enterprise_contract')
  ),
  assigned_at_ms INTEGER NOT NULL,
  assigned_by_user_id TEXT,
  expires_at_ms INTEGER,
  revoked_at_ms INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  FOREIGN KEY (assigned_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CHECK (expires_at_ms IS NULL OR expires_at_ms > assigned_at_ms),
  CHECK (
    (status = 'active' AND revoked_at_ms IS NULL)
    OR (status = 'revoked' AND revoked_at_ms IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_subscription_bindings_one_active
ON user_subscription_bindings(user_id)
WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_user_subscription_bindings_user_id
ON user_subscription_bindings(user_id);

CREATE INDEX IF NOT EXISTS idx_user_subscription_bindings_plan_id
ON user_subscription_bindings(plan_id);

CREATE INDEX IF NOT EXISTS idx_user_subscription_bindings_status
ON user_subscription_bindings(status);
