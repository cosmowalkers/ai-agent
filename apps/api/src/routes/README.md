# Authentication interface inventory

认证接口按使用场景拆成三组。`/auth/admin/*` 和 `/auth/web/*` 只负责登录链路，`/account/*` 只负责已登录用户的账号管理。

## Admin

| Method | Path                         | Purpose                          |
| ------ | ---------------------------- | -------------------------------- |
| POST   | `/auth/admin/password/login` | Admin password login             |
| POST   | `/auth/admin/token/refresh`  | Refresh the admin access token   |
| POST   | `/auth/admin/logout`         | Revoke the current admin session |

## Web

| Method | Path                        | Purpose                        |
| ------ | --------------------------- | ------------------------------ |
| POST   | `/auth/web/password/login`  | Web password login             |
| GET    | `/auth/web/github/start`    | Start GitHub login             |
| GET    | `/auth/web/github/callback` | Complete GitHub login          |
| POST   | `/auth/web/token/refresh`   | Refresh the web access token   |
| POST   | `/auth/web/logout`          | Revoke the current web session |

## Account

| Method | Path                                   | Purpose                          |
| ------ | -------------------------------------- | -------------------------------- |
| GET    | `/account/sessions`                    | List the current user's sessions |
| POST   | `/account/sessions/:sessionId/revoke`  | Revoke one session               |
| POST   | `/account/sessions/revoke-others`      | Revoke all other sessions        |
| GET    | `/account/oauth/github/start`          | Start GitHub account binding     |
| GET    | `/account/oauth/github/callback`       | Complete GitHub account binding  |
| GET    | `/account/oauth-identities`            | List linked OAuth identities     |
| POST   | `/account/oauth-identities/:id/unlink` | Unlink an OAuth identity         |

## Refresh error codes

| Status | Code                   | Meaning                              |
| ------ | ---------------------- | ------------------------------------ |
| 401    | `AUTH_REFRESH_MISSING` | Refresh token is missing             |
| 401    | `AUTH_REFRESH_EXPIRED` | Refresh token has expired            |
| 401    | `AUTH_SESSION_REVOKED` | Session has been revoked             |
| 401    | `AUTH_REFRESH_REUSED`  | A refresh token was reused           |
| 403    | `AUTH_APP_MISMATCH`    | Token belongs to another application |
