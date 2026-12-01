# Registered routes

This inventory follows src/routes/index.ts. OAuth and account session-management endpoints are not implemented.

| Method | Path | Authentication / purpose |
| --- | --- | --- |
| GET | /health | Public health check |
| POST | /rpc/system/ping | Public ping |
| GET | /rpc/catalog/list | Public sample catalog |
| GET | /rpc/order/detail | Public sample order |
| GET | /rpc/user/profile | Active web/admin session |
| POST | /rpc/user/profile/default-avatar/upload | Admin owner uploads a default avatar |
| GET | /rpc/user/profile/avatar | Authenticated avatar download |
| GET | /rpc/role/list | Admin role management |
| POST | /rpc/role/create | Admin owner creates a role |
| POST | /rpc/role/disable/:roleId | Admin owner disables a role |
| POST | /rpc/role/delete/:roleId | Admin owner deletes a role |
| POST | /auth/admin/password/login | Admin password login; Bearer token pair |
| POST | /auth/admin/token/refresh | Admin refresh token in JSON |
| POST | /auth/admin/logout | Admin refresh token in JSON |
| POST | /auth/web/password/login | Web password login; HttpOnly cookies |
| POST | /auth/web/token/refresh | Refresh cookie rotation; no body |
| POST | /auth/web/logout | Revoke cookie session and clear cookies; no body |
| GET | /rpc/chat/workspace | Current Cow preferences |
| PATCH | /rpc/chat/preferences | Current Cow memory preference |
| GET, POST | /rpc/chat/conversations | List/search or create conversations |
| GET, PATCH, DELETE | /rpc/chat/conversations/:id | Owned history, rename, delete |
| POST | /rpc/chat | Owned conversation turn; streamed plain text |
| GET, DELETE | /rpc/chat/memories | List or clear current Cow memories |
| PATCH, DELETE | /rpc/chat/memories/:id | Update or delete an owned Cow memory |
| GET | /rpc/agent/my/:agentId/care-plan | Read an Agent's proactive care plan |
| PATCH | /rpc/agent/my/:agentId/care-plan | Save an Agent's proactive care plan |
| GET | /rpc/agent/my/:agentId/care-events | List generated proactive care events |
| POST | /rpc/agent/my/:agentId/care-events/generate | Manually generate a care message |

Web login and all cookie-authenticated mutations require an Origin matching WEB_ORIGIN or an exact entry in WEB_ADDITIONAL_ORIGINS. Browser requests include credentials. Production Web uses its Pages /api proxy, so auth cookies remain first-party. Web login/refresh JSON includes session metadata and expiry durations, never credentials. Admin Bearer authentication remains separate.

Refresh failures use HTTP 401 with AUTH.REFRESH_EXPIRED, AUTH.REFRESH_REUSED or AUTH.SESSION_REVOKED; missing Web role uses HTTP 403 / AUTH.FORBIDDEN_APP. Refresh token reuse revokes the entire session. Transient model failures use 502; a model connection timeout uses 504 / SYSTEM.UPSTREAM_TIMEOUT.

See apps/api/dev/cow-chat.md for chat behavior and apps/api/README.md for configuration and migrations.
