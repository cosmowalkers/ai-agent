# Admin

The current app is an environment overview and API integration shell. Admin authorization remains enforced by the API's application/role checks.

Use pnpm --filter admin dev for local development on port 3006. Configure APP_ENV and API_BASE_URL in the appropriate local environment file. Use pnpm --filter admin build followed by pnpm --filter admin start for a Next server deployment.

This app now uses Next's proxy.ts convention and requires a Next runtime. Static export was removed because it disables the cookie-refresh proxy; deploying only an out directory on Cloudflare Pages is no longer supported. Deploy to a host that runs Next, or use an appropriate Cloudflare Next runtime adapter. The Web app remains independently exportable to Pages.

The proxy refreshes an existing Admin cookie session when its access cookie has expired or the API rejects its access token. Production cookies are Secure, HttpOnly and SameSite=Lax, with TTLs from the refresh response. A revoked session clears its cookies; network failures and upstream 5xx responses preserve them for retry. The proxy is not the authorization layer, and the overview page is public. There is no Admin login UI in this shell.

Authentication regressions, including this proxy, run with pnpm --filter @repo/api test:auth. No credentials or deployment are needed for tests.
