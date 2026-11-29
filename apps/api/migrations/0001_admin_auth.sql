-- D1 / SQLite field conventions:
-- primary key: TEXT
-- timestamp: INTEGER, stored as milliseconds since Unix epoch
-- boolean: INTEGER with CHECK (value IN (0, 1))
-- enum: TEXT with CHECK
-- JSON: TEXT

-- User identity is independent from password and OAuth credentials.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'deleted')),
  display_name TEXT,
  avatar_url TEXT,
  primary_email_id TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  last_login_at_ms INTEGER
);

CREATE TABLE IF NOT EXISTS user_emails (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  normalized_email TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  verified_at_ms INTEGER,
  source TEXT NOT NULL CHECK (
    source IN ('password', 'github', 'google', 'manual')
  ),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_emails_normalized_email_unique
ON user_emails(normalized_email);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_emails_user_normalized_unique
ON user_emails(user_id, normalized_email);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_emails_one_primary_per_user
ON user_emails(user_id)
WHERE is_primary = 1;

CREATE INDEX IF NOT EXISTS idx_user_emails_user_id
ON user_emails(user_id);

CREATE TABLE IF NOT EXISTS password_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email_id TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_algo TEXT NOT NULL CHECK (password_algo IN ('argon2id', 'bcrypt')),
  password_updated_at_ms INTEGER NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until_ms INTEGER,
  must_reset_password INTEGER NOT NULL DEFAULT 0 CHECK (must_reset_password IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (email_id) REFERENCES user_emails(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_password_credentials_user_id
ON password_credentials(user_id);

CREATE INDEX IF NOT EXISTS idx_password_credentials_email_id
ON password_credentials(email_id);

CREATE TABLE IF NOT EXISTS oauth_identities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'google')),
  provider_subject TEXT NOT NULL,
  email_id TEXT,
  provider_username TEXT,
  provider_email TEXT,
  profile_snapshot TEXT,
  linked_at_ms INTEGER NOT NULL,
  last_used_at_ms INTEGER,
  unlinked_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (email_id) REFERENCES user_emails(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_identities_provider_subject_unique
ON oauth_identities(provider, provider_subject);

CREATE INDEX IF NOT EXISTS idx_oauth_identities_user_id
ON oauth_identities(user_id);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  created_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS application_auth_methods (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('password', 'github', 'google')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_role_bindings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  granted_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  session_type TEXT NOT NULL CHECK (session_type IN ('web', 'admin')),
  device_name TEXT,
  user_agent TEXT,
  ip TEXT,
  last_seen_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER,
  revoke_reason TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  jti_hash TEXT NOT NULL,
  parent_token_id TEXT,
  issued_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  used_at_ms INTEGER,
  revoked_at_ms INTEGER,
  replaced_by_token_id TEXT,
  FOREIGN KEY (session_id) REFERENCES auth_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_token_id) REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  FOREIGN KEY (replaced_by_token_id) REFERENCES refresh_tokens(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_applications_code_unique
ON applications(code);

CREATE UNIQUE INDEX IF NOT EXISTS idx_application_auth_methods_application_provider_unique
ON application_auth_methods(application_id, provider);

CREATE INDEX IF NOT EXISTS idx_application_auth_methods_application_id
ON application_auth_methods(application_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_roles_application_code_unique
ON roles(application_id, code);

CREATE INDEX IF NOT EXISTS idx_user_role_bindings_user_id
ON user_role_bindings(user_id);

CREATE INDEX IF NOT EXISTS idx_user_role_bindings_role_id
ON user_role_bindings(role_id);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id
ON auth_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_application_id
ON auth_sessions(application_id);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_session_id
ON refresh_tokens(session_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_refresh_tokens_jti_hash_unique
ON refresh_tokens(jti_hash);

INSERT OR IGNORE INTO applications (id, code, name, status, created_at_ms)
VALUES
  ('app-web', 'web', 'Web', 'active', 0),
  ('app-admin', 'admin', 'Admin', 'active', 0);

INSERT OR IGNORE INTO application_auth_methods (
  id,
  application_id,
  provider,
  enabled,
  created_at_ms,
  updated_at_ms
)
VALUES
  ('app-web-password', 'app-web', 'password', 1, 0, 0),
  ('app-web-github', 'app-web', 'github', 1, 0, 0),
  ('app-web-google', 'app-web', 'google', 0, 0, 0),
  ('app-admin-password', 'app-admin', 'password', 1, 0, 0),
  ('app-admin-github', 'app-admin', 'github', 0, 0, 0),
  ('app-admin-google', 'app-admin', 'google', 0, 0, 0);

INSERT OR IGNORE INTO roles (id, application_id, code, name, created_at_ms)
VALUES
  (
    '019e0c99-85c9-7c13-a83c-2e00a09d54e3',
    'app-admin',
    'admin_owner',
    'Admin owner',
    0
  ),
  ('role-admin-operator', 'app-admin', 'admin_operator', 'Admin operator', 0),
  ('role-web-user', 'app-web', 'web_user', 'Web user', 0);
