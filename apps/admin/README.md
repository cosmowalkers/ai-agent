# Admin

The current app is an environment overview and API integration shell. Admin authorization remains enforced by the API's application/role checks.

Use pnpm --filter admin dev for local development on port 3006. Configure APP_ENV and API_BASE_URL in the appropriate local environment file. Use pnpm --filter admin build followed by pnpm --filter admin start for a Next server deployment.

This app uses Next's proxy.ts convention and requires a Next runtime. Production uses OpenNext on the ai-agent-admin-runtime Cloudflare Worker. The ai-agent-admin Pages project forwards requests to that Worker, retaining the existing https://ai-agent-admin-6nj.pages.dev address and the API's configured Admin origin. The Web app remains independently exportable to Pages.

Run `pnpm --filter admin run deploy` to build the OpenNext bundle, deploy the runtime Worker, then update the Pages proxy. Use `run deploy` explicitly: `pnpm deploy` is pnpm's workspace packaging command. For individual steps, use `pnpm --filter admin build:cloudflare`, `pnpm --filter admin deploy:runtime`, and `pnpm --filter admin deploy:pages`. Uploading only `.next` or the old static `out` folder does not deploy the refresh proxy.

The runtime's bindings and production environment variables are in wrangler.jsonc. The Pages proxy defaults to the runtime's workers.dev address; ADMIN_RUNTIME_ORIGIN can override it. Next's public `_next/static` assets use immutable caching; responses setting cookies are private and must not be cached.

The pinned @opennextjs/aws dependency has a pnpm patch for Windows directory links. The adapter copies dependency links before some target directories exist; inferring their type creates file links that fail with EPERM. The patch uses explicit absolute directory junctions on Windows and preserves the original behavior on other platforms. Install dependencies from the repository root so pnpm applies this patch.

The proxy refreshes an existing Admin cookie session when its access cookie has expired or the API rejects its access token. Production cookies are Secure, HttpOnly and SameSite=Lax, with TTLs from the refresh response. A revoked session clears its cookies; network failures and upstream 5xx responses preserve them for retry. The proxy is not the authorization layer, and the overview page is public. There is no Admin login UI in this shell.

Authentication regressions, including this proxy, run with pnpm --filter @repo/api test:auth. No credentials or deployment are needed for tests.
