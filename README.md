# Cow / ai-agent

A pnpm + Turborepo workspace for the Cow chat app and its authentication API.

| Workspace | Role |
| --- | --- |
| apps/web | Next static chat UI; Cloudflare Pages Worker forwards /api to the backend |
| apps/api | Hono Cloudflare Worker; D1 auth, conversations/memories and streamed model gateway |
| apps/admin | Next runtime integration shell with Admin cookie-refresh proxy |
| packages/contracts | Shared Zod request/response contracts |
| packages/ui | Shared UI primitives |
| packages/eslint-config, packages/typescript-config | Shared checks |

Requires Node >=24 and the pnpm version recorded in package.json. Install with pnpm install --frozen-lockfile. Configure local Web/Admin environment files and API .dev.vars as described in each app README, then run pnpm dev. Local ports are Web 3000, Admin 3006 and API 8787.

Each app's `predev` hook runs `scripts/kill-port.mjs` to terminate any stale dev server left holding its port (e.g. an earlier session that wasn't stopped), so `pnpm dev` won't fail with a port-in-use error. Run `pnpm dev:clean` to free those ports explicitly.

Verification: pnpm lint, pnpm check-types, pnpm test and pnpm build. The API build is a Wrangler dry run. Tests use isolated databases and simulated model responses. CI runs the same commands without credentials or deployment.

Web login uses HttpOnly cookies and production same-origin /api forwarding. Chat turns have ownership checks, idempotency, streaming, cancellation, bounded provider requests and per-Agent memories. See apps/api/src/routes/README.md for the implemented routes.

Deployment details: apps/web/README.md, apps/api/README.md and apps/admin/README.md. Web must include out/_worker.js and out/_routes.json on Pages; Admin requires a Next runtime. Database migration commands track D1 history and reject unbaselined raw-SQL installations before applying schema changes.

The November 30, 2026 architecture review fixes and acceptance criteria are recorded in docs/review-fixes-20261130.md.
