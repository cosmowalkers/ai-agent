# Inbox AI chat

The Web homepage uses AI Elements and `useChat` with `TextStreamChatTransport`.
Requests go to `POST /rpc/chat/inbox` in the Hono API, not a Next.js API route.
The endpoint requires a valid Web session and calls DeepSeek's OpenAI-compatible
`/chat/completions` endpoint with `stream: true`, then converts its SSE response
to a UTF-8 plain text stream.

## Local setup

1. Copy `.dev.vars.example` to `.dev.vars` in `apps/api` if you do not already
   have that file. Preserve existing JWT secrets. Set `DEEPSEEK_API_KEY` locally.
2. From the repo root, run `pnpm --filter @repo/api db:setup:local` for a fresh
   local database, then `pnpm --filter @repo/api dev`.
3. In a second terminal, run `pnpm --filter web dev`. Wrangler listens on
   `http://127.0.0.1:8787` by default, and the Web environment points there.
4. Open `http://localhost:3000/login` and sign in using the local Web-enabled
   account `mengpangyu@foxmail.com` with the local shared password configured in
   `dev/seed-admin.sql`. The admin account is
   `cosmo@foxmail.com`; it has an admin role and cannot log into Web.
5. Select a sample conversation, submit a question, and check that the reply
   appears progressively. The stop button aborts the request and the model stream.

`WEB_ORIGIN` and `ADMIN_ORIGIN` in Wrangler control CORS. Set these to the actual
origins in each deployed environment. For production, configure the DeepSeek key
with `wrangler secret put DEEPSEEK_API_KEY` for the target environment. Never
expose the key through a `NEXT_PUBLIC_` variable.

The HTTP transport uses `authFetch`, so access-token refresh and a single retry
happen before reading the model stream. Errors before streaming use the normal
API failure envelope. Midstream errors terminate the stream and surface through
`useChat`.

The backend preserves incomplete SSE lines in a buffer, forwards each
`delta.content` as soon as it arrives, and sends `x-accel-buffering: no`. The
frontend maintains a separate Unicode-safe typewriter display state, so a
buffered response still appears progressively at 18ms per character.

The homepage currently contains sample mail context. Messages live in browser
component state and reset when switching conversations or reloading the page.
Persistent chats, tools, attachments, and billing are outside this integration.
Only text parts are sent to LangChain; other AI SDK parts are accepted and skipped.
The client sends up to 19 recent messages, within the contract's 20-message limit.
