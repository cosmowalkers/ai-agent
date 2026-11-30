# Cow chat

The web app calls the authenticated Hono API at `/rpc/chat`.

- `GET /workspace`: initialize the user's default Cow and read memory preferences.
- `GET /conversations?q=&cursor=`: search titles and message content, 40 conversations per page.
- `POST /conversations`: create a conversation.
- `GET /conversations/:id?cursor=`: read 40 messages, oldest first within each page.
- `PATCH /conversations/:id`: rename with `{ "title": "…" }`.
- `DELETE /conversations/:id`: delete the conversation and messages; independently stored memories remain.
- `POST /`: stream a reply with `conversationId`, UI `messages`, and optional `llmConfig`.
- `PATCH /preferences`: set `{ "memoryEnabled": false }` to stop memory retrieval and extraction.
- `GET /memories?cursor=`: list stored memories, 40 per page.
- `DELETE /memories/:id`, `DELETE /memories`: remove one or all Cow memories.

Every resource is scoped to the authenticated user. Pagination uses a timestamp plus ID so messages with identical timestamps are not skipped. Reusing a client message ID retries the same user turn; a completed reply is replayed.

Apply migration `0007_cow_conversations.sql` before running the updated API. It preserves existing conversation and memory rows, removes the single-conversation constraint, and adds memory preferences and a conversation turn lease.

For an existing local database already at 0006, run `pnpm --filter @repo/api db:migrate:cow:local` **once**. The legacy migration scripts execute SQL files directly and are not idempotent. Do not rerun the entire setup on an existing database. A fresh local database can use `db:setup:local`. For production, inspect the D1 migration history first: installations using `d1 migrations apply` should apply pending migrations; installations previously migrated with raw SQL should execute only 0007 once after a backup. Do not replay 0003 or 0007.

The memory preference and memory management cover the user's legacy companions too. All Cow conversations share the user's active memories. The old `/rpc/chat/inbox` endpoints have been removed; email/password remains solely for account authentication.

The production web origin is `https://cow.cosmowalkers.top`. Deploy the static `apps/web/out` output and apply pending D1 migrations before deploying the Worker. DNS and deployment are separate operational steps.
