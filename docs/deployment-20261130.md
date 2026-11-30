# Production deployment — 2026-11-30

The API, Web and Admin have been deployed to Cloudflare production. The source repair is commit `77258f3`; the subsequent runtime adapters, origin fallback and deployment documentation are additional workspace changes.

| Component          | Production address                                    | Deployed version                              |
| ------------------ | ----------------------------------------------------- | --------------------------------------------- |
| API                | https://api-production.mengpangyu.workers.dev         | Worker `86f3ceb9-dc7a-4c72-bc18-f30485d9e7da` |
| Web                | https://ai-agent-web-5o6.pages.dev                    | Pages deployment `05c04ab8`                   |
| Admin              | https://ai-agent-admin-6nj.pages.dev                  | Pages deployment `4fa9c63d`                   |
| Admin Next runtime | https://ai-agent-admin-runtime.mengpangyu.workers.dev | Worker `a17943f5-4fd0-4e4c-aa29-7578a3c4282b` |

## Database

Production D1 `ai-agent-production-auth` had migrations through `0004`. Its migration history and schema were checked before applying pending tracked migrations `0005_agent_companions.sql`, `0006_agent_chat_memory.sql` and `0007_cow_conversations.sql`. All succeeded. The resulting schema and migration history were checked again. No seed or destructive reset was run.

The pre-migration Time Travel bookmark is `0000000b-00000000-00005133-76e5b05bb8b147e326ad2eeea1811f76`. The API Worker version before this deployment was `84628191-9b73-4733-8b23-d72eda1d8f51`. These are reference points for an incident response, not instructions to revert the healthy deployment.

## Deployment changes

- Admin uses OpenNext on a Worker. Its existing Pages domain forwards all requests to this runtime, retaining request bodies, cookies and streaming responses. Runtime redirects are rewritten to the public Pages domain. Responses setting cookies are private and are not cached.
- The pinned OpenNext AWS adapter has a pnpm patch for a reproduced Windows build failure: dependency directory links created before their targets were copied were inferred as file links and failed with EPERM. Windows now uses explicit directory junctions. Other platforms retain the original behavior.
- The Admin environment badge renders on the server so browser hydration does not attempt to validate server-only environment variables.
- The API deploy script explicitly targets production.
- The Web Pages domain is explicitly included in `WEB_ADDITIONAL_ORIGINS`; both CORS and CSRF use exact matches. The original custom domain remains in `WEB_ORIGIN`. Cookies remain host-only, so each hostname has its own session.

## Verification

Both production builds succeeded. Admin lint/type checks and API type checks passed. The complete authentication suite passed after these changes, including origin fallback login/refresh, rejection of unconfigured and lookalike domains, replay revocation, transient failure handling, browser session storage and Admin Pages forwarding/streaming.

Production HTTP checks confirmed:

- API and Web-proxied health return 200 with a healthy D1 query; unauthenticated profile requests return 401.
- A refresh without credentials returns 401 and clears both Web cookies with Secure, HttpOnly and SameSite=Lax flags.
- Both explicitly configured Web origins pass the Origin gate; unrelated, missing and preview origins return 403. Web cannot proxy Admin authentication endpoints.
- Admin's original Pages domain and runtime return 200. An invalid fake refresh session clears all three Admin cookies on both endpoints, proving the deployed Next proxy executes. The Pages response is `private, no-store`; static script assets return 200 with immutable caching.

Browser checks on the production Pages domains confirmed the Web login form renders, unauthenticated chat redirects to login, and a same-origin refresh reaches the API and returns the expected 401. No token/session keys were present in this fresh browser's localStorage. Admin renders production environment information without browser console or hydration errors.

No real production user credentials were supplied. These checks did not perform a successful production user login or a live model chat; those flows remain covered by the earlier isolated integration tests with mocked models.

## Custom Web domain

At deployment time, a public DNS query for `cow.cosmowalkers.top` returned NXDOMAIN. Local browser and HTTP requests could not complete TLS. The stable Pages domain above is available and explicitly permitted to authenticate.

Restore a DNS record at the authoritative DNS provider for `cosmowalkers.top`: name `cow`, type `CNAME`, target `ai-agent-web-5o6.pages.dev`. Confirm the custom-domain association/certificate in the existing Cloudflare Pages project and recheck HTTPS after DNS propagation. The current session has Cloudflare deployment access but no callable access to the authoritative external DNS provider; no external DNS record was changed.

Users need to log in again following the migration from localStorage credentials to HttpOnly cookies.

## Repeat deployment

From the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm --filter @repo/api run deploy
pnpm --filter web build
pnpm --filter @repo/api exec wrangler pages deploy ../web/out --project-name ai-agent-web --branch main
pnpm --filter admin run deploy
```

Production migrations are a separate, deliberate step when new migrations exist. Do not seed production. Use `run deploy` for package scripts because `pnpm deploy` is pnpm's own workspace packaging command.
