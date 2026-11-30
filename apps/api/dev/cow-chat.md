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
- `PATCH /memories/:id`: update non-empty content/type/importance/status fields.
- `DELETE /memories/:id`, `DELETE /memories`: remove one or all Cow memories.

Every resource is scoped to the authenticated user. Pagination uses a timestamp plus ID so messages with identical timestamps are not skipped. Reusing a client message ID retries the same user turn; a completed reply is replayed.

Apply migrations `0007_cow_conversations.sql` and `0008_agent_safety_prompts.sql` before running the updated API. Migration 0008 adds optional Agent style and guardrail prompts; existing rows remain valid with both columns null.

Local setup now uses D1's migration history. A fresh database can use `db:setup:local`; subsequent runs of `db:migrate:local` apply pending files only. Databases initialized with raw SQL require a verified migration baseline first; the runner refuses to replay them automatically. See `apps/api/README.md`. Production migration history and backups must be inspected separately before applying pending migrations.

Memory preference and management apply to the current Cow. Chat retrieval and extraction always use the conversation's Agent ID, so other companions' information is isolated. Conversations with the same Agent share its active memories. Memories contain individual user assertions with normalized duplicate detection; questions and requests not to remember are skipped. The list includes source-message details while the source exists, then null after source deletion. PATCH returns `{ updated: true }`; GET reflects the new values. The old `/rpc/chat/inbox` endpoints have been removed; email/password remains solely for account authentication.

Before reply generation, the API writes a `conversation-safety-v1` structured analysis to the user message `metadata_json`. It can continue the turn, add a soft boundary or redirect instruction, return a refusal, or enter crisis support. Refusal and crisis-support replies skip ordinary chat generation and long-term memory extraction. If structured output is unavailable, the API uses a conservative reply policy and disables memory extraction for that turn.

Failed and canceled replies remain visible and retryable in history. Only completed messages enter subsequent model prompts. A length-limited or broken upstream response is failed, not replayed as complete. A completed retry replays the stored answer; using the same message ID with different text returns 409. The turn module owns a single finalization path and releases its lease after persistence on completion, failure and cancellation.

Custom providers are restricted to administrator-approved HTTPS hosts; redirects are rejected. Chat supports Chat Completions and Responses wire protocols. The safety classifier reuses the configured provider, tries compatible LangChain structured-output methods, and keeps the same egress restrictions. Request/stream limits and timeout are documented in `apps/api/README.md`.

The production web origin is `https://cow.cosmowalkers.top`. Deploy the complete static `apps/web/out` output, including `_worker.js` and `_routes.json` for the same-origin `/api` proxy. Coordinate API and Web updates and re-login after upgrading from localStorage sessions. DNS and deployment are separate operational steps.
