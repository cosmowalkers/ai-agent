# API Worker

Run commands from the repository root with pnpm --filter @repo/api.

- dev: local Wrangler server.
- check-types: TypeScript validation.
- build: bundle the Worker with Wrangler --dry-run into dist; never publishes.
- test: isolated authentication, Web client, Admin proxy, chat, streaming and migration regressions.
- deploy: explicit deployment command; CI only validates and builds.

Create apps/api/.dev.vars with JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, ACCESS_TOKEN_TTL_SEC and REFRESH_TOKEN_TTL_SEC. Use different random secrets for access and refresh tokens. Configure WEB_ORIGIN and ADMIN_ORIGIN in wrangler.jsonc; local Web defaults to http://localhost:3000. Production secrets must be configured in Worker secrets, not committed.

## Web sessions and deployment

Web login/refresh set host-only HttpOnly cookies. Production cookies are Secure and SameSite=Lax. Refresh and logout read the refresh cookie, with no token body. Login/refresh responses expose only session metadata and TTLs. Cookie-authenticated write requests and Web auth POSTs require an exact match against WEB_ORIGIN or the optional comma-separated WEB_ADDITIONAL_ORIGINS. Production explicitly allows the Web project's stable Pages domain as a fallback; arbitrary preview domains are excluded. CORS permits credentials only for configured origins.

The production static Web includes a Cloudflare Pages advanced-mode Worker in out/_worker.js and routing in out/_routes.json. It forwards /api/* to this API, preserves Set-Cookie and streaming, and prevents reliance on third-party cookies between cosmowalkers.top and workers.dev. Deploy the complete out directory, including those two files; a plain static-only host needs an equivalent same-origin reverse proxy. Pages API_BASE_URL can override the existing production API origin. Deploy Web and API together; existing Web sessions saved in localStorage must log in again, and the new client removes the old storage entry.

The Admin app requires a Next runtime after its static-export setting was removed; it cannot be deployed as only out/ on Pages. See apps/admin/README.md. Every protected API independently verifies session/application/roles.

## Model gateway

Platform model settings are DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL and DEEPSEEK_MODEL. The API key belongs in Worker secrets. Custom models use HTTPS, port 443, exact allowed hostnames, and URLs without userinfo, query strings or fragments. Defaults: api.deepseek.com, api.openai.com, openrouter.ai, api.moonshot.cn, api.moonshot.ai, dashscope.aliyuncs.com.

CUSTOM_MODEL_ALLOWED_HOSTS is an optional comma-separated replacement allowlist. An empty value disables custom models. Only add trusted public providers; do not add attacker-controlled domains or names resolving to internal networks. Clients cannot change this allowlist. Redirects are never followed. Only the operator-configured platform model may use HTTP/nonstandard ports in development or tests.

Chat request bodies are limited to 256 KiB, individual user text to 16000 characters, upstream streams to 1 MiB, and assistant output to 64000 characters. Turns time out after 150 seconds. Provider credentials/errors are never echoed to clients. A user's custom API key passes through the Worker to the selected provider; it is not stored in the database. The Web settings explain this flow.

## Local migrations

For a new local database: pnpm --filter @repo/api db:setup:local. For an existing versioned local database: pnpm --filter @repo/api db:migrate:local. The init and Cow aliases use the same migration runner. D1 records applied filenames; repeated runs apply only pending migrations. The seed remains an explicit local-only command.

The runner detects databases that contain users but have no recorded 0001 baseline and stops before modifying their schema. For older installations created with raw SQL: back up first, inspect the real tables/columns/indexes against each migration and reconcile D1 history to only the migrations actually applied. Do not blindly replay ALTER TABLE migrations or record unverified filenames. After reconciliation, the versioned runner can apply the remainder. There are no new SQL migrations in this repair.

Production migration history and backups must be inspected separately before d1 migrations apply --env production --remote. Local commands always use --local. Migration tests use --persist-to with fresh temporary directories; they never modify the developer or production databases.
