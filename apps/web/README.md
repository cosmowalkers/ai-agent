# Cow Web

Next static export for the Cow chat UI. Run pnpm --filter web dev locally, with NEXT_PUBLIC_APP_ENV, NEXT_PUBLIC_API_BASE_URL, APP_ENV and API_BASE_URL in a local environment file. The local API normally runs on port 8787 and WEB_ORIGIN must exactly match the browser origin, normally http://localhost:3000.

Run pnpm --filter web build to export out/, normalize Next prefetch filenames and validate deployment artifacts. Production browser calls use same-origin /api/*; development/test calls use NEXT_PUBLIC_API_BASE_URL.

Deploy the complete apps/web/out directory to Cloudflare Pages, including _worker.js and _routes.json. The advanced-mode Worker forwards API traffic and streams to the existing production API origin, overridable by a Pages API_BASE_URL variable. It preserves host-only HttpOnly auth cookies, filters unrelated site cookies, excludes Admin auth, rejects redirects and disables API caching. Pages must run this Worker; uploading HTML/assets to a host that ignores _worker.js requires a matching same-origin /api reverse proxy.

Login and refresh responses contain no tokens. The browser sends credentials on API calls and coordinates refresh using an in-tab promise and Web Locks across tabs where supported. Reloads authenticate through the API, rather than localStorage. Older web:client-session credentials are removed at bootstrap. Deploy Web and API together and log in again after upgrading.

Platform model credentials live in the Worker. Optional user-provided model configuration stays in the current browser and is forwarded through the API only for chat. Custom endpoints require HTTPS and an administrator-approved provider host. Theme selection remains local.

Long-term memories are isolated by Cow/Agent and shared across that Cow's conversations. Settings can disable retrieval/extraction or remove memories; deleting a conversation retains independent memories and detaches deleted source messages. See apps/api/dev/cow-chat.md for the HTTP contract and apps/api/README.md for API configuration.
