-- This seed is for local development only.
-- It provides accounts for testing admin login, refresh, and logout.

INSERT OR IGNORE INTO users (
  id,
  status,
  display_name,
  primary_email_id,
  created_at_ms,
  updated_at_ms,
  last_login_at_ms
)
VALUES
  (
    '019e0c99-85c9-7c13-a83c-2e0210f6fb9f',
    'active',
    'MXY Admin',
    '019e0c99-85c9-7c13-a83c-2e035a7927c5',
    1746816000000,
    1746816000000,
    NULL
  ),
  (
    '019e0c99-85c9-7c13-a83c-2e0681877bba',
    'active',
    'MXY Web User',
    '019e0c99-85c9-7c13-a83c-2e08d746c47f',
    1746816000000,
    1746816000000,
    NULL
  );

INSERT OR IGNORE INTO user_emails (
  id,
  user_id,
  email,
  normalized_email,
  is_primary,
  is_verified,
  verified_at_ms,
  source,
  created_at_ms,
  updated_at_ms
)
VALUES
  (
    '019e0c99-85c9-7c13-a83c-2e035a7927c5',
    '019e0c99-85c9-7c13-a83c-2e0210f6fb9f',
    'cosmo@foxmail.com',
    'cosmo@foxmail.com',
    1,
    1,
    1746816000000,
    'password',
    1746816000000,
    1746816000000
  ),
  (
    '019e0c99-85c9-7c13-a83c-2e08d746c47f',
    '019e0c99-85c9-7c13-a83c-2e0681877bba',
    'cow@gmail.com',
    'cow@gmail.com',
    1,
    1,
    1746816000000,
    'password',
    1746816000000,
    1746816000000
  );

-- Development password hashes for the local accounts.
-- Web account cow@gmail.com uses cosmo123; never reuse it in production.
INSERT OR IGNORE INTO password_credentials (
  id,
  user_id,
  email_id,
  password_hash,
  password_algo,
  password_updated_at_ms,
  failed_attempts,
  locked_until_ms,
  must_reset_password,
  created_at_ms,
  updated_at_ms
)
VALUES
  (
    '019e0c99-85c9-7c13-a83c-2e0411494743',
    '019e0c99-85c9-7c13-a83c-2e0210f6fb9f',
    '019e0c99-85c9-7c13-a83c-2e035a7927c5',
    '$2b$12$xrILWxvM6J2bTTQFp0lMUOo3JrTlPXSTVqGMuMquH3B44aRHoK0gC',
    'bcrypt',
    1746816000000,
    0,
    NULL,
    0,
    1746816000000,
    1746816000000
  ),
  (
    '019e0c99-85c9-7c13-a83c-2e094da9a3db',
    '019e0c99-85c9-7c13-a83c-2e0681877bba',
    '019e0c99-85c9-7c13-a83c-2e08d746c47f',
    '$2b$12$iNyzeWzZHSs1vgHhnjkY/eGe8eCRNglypSRSDH2Ed3P9Z39718itS',
    'bcrypt',
    1746816000000,
    0,
    NULL,
    0,
    1746816000000,
    1746816000000
  );

INSERT OR IGNORE INTO user_role_bindings (
  id,
  user_id,
  role_id,
  status,
  granted_at_ms,
  revoked_at_ms
)
VALUES
  (
    '019e0c99-85c9-7c13-a83c-2e059dcee3f9',
    '019e0c99-85c9-7c13-a83c-2e0210f6fb9f',
    '019e0c99-85c9-7c13-a83c-2e00a09d54e3',
    'active',
    1746816000000,
    NULL
  );

-- Keep an existing local database aligned when the seed is re-run.
UPDATE users
SET display_name = 'MXY Admin'
WHERE id = '019e0c99-85c9-7c13-a83c-2e0210f6fb9f';

UPDATE users
SET display_name = 'MXY Web User'
WHERE id = '019e0c99-85c9-7c13-a83c-2e0681877bba';

UPDATE user_emails
SET email = 'cosmo@foxmail.com',
    normalized_email = 'cosmo@foxmail.com'
WHERE id = '019e0c99-85c9-7c13-a83c-2e035a7927c5';

UPDATE user_emails
SET email = 'cow@gmail.com',
    normalized_email = 'cow@gmail.com'
WHERE id = '019e0c99-85c9-7c13-a83c-2e08d746c47f';

UPDATE password_credentials
SET password_hash = '$2b$12$rjX/9Wj/9ZEiN/Rnk//9g.VIR979oD838P8xvPdEVM2PZhNCt7M/K',
    password_updated_at_ms = 1746816000000,
    updated_at_ms = 1746816000000,
    failed_attempts = 0,
    locked_until_ms = NULL,
    must_reset_password = 0
WHERE id = '019e0c99-85c9-7c13-a83c-2e0411494743';

UPDATE password_credentials
SET password_hash = '$2b$12$iNyzeWzZHSs1vgHhnjkY/eGe8eCRNglypSRSDH2Ed3P9Z39718itS',
    password_updated_at_ms = 1746816000000,
    updated_at_ms = 1746816000000,
    failed_attempts = 0,
    locked_until_ms = NULL,
    must_reset_password = 0
WHERE id = '019e0c99-85c9-7c13-a83c-2e094da9a3db';

INSERT OR IGNORE INTO user_role_bindings (
  id,
  user_id,
  role_id,
  status,
  granted_at_ms,
  revoked_at_ms
)
VALUES
  (
    '019e0c99-85c9-7c13-a83c-2e0a5f2a6c11',
    '019e0c99-85c9-7c13-a83c-2e0681877bba',
    'role-web-user',
    'active',
    1746816000000,
    NULL
  );
