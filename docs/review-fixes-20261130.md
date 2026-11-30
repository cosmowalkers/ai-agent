# Architecture review remediation — 2026-11-30

Scope: the user requested fixes for all issues in the architecture review. No live deployment or production database changes are part of this patch.

| Review finding | Required behavior / implementation |
| --- | --- |
| Web access/refresh tokens persisted in localStorage, including production | Web responses contain only session metadata and TTLs; HttpOnly cookie credentials; remove old browser credential entry; reload authenticates through the API |
| Static Web and workers.dev API have different sites | Production same-origin /api proxy shipped in Pages output; forward cookies and streams without third-party-cookie dependency; validate output artifacts |
| Cookie authentication needs complete request protection | Secure production cookies, credential CORS, exact Origin check for cookie mutations/auth POSTs, rotation/replay revocation, idempotent logout; coordinate client refresh across requests/tabs |
| Oversized chat route / uncertain cancel state | ChatTurn module owns request lifecycle, idempotency, context, stream parsing, terminal persistence and lease release; route handles HTTP validation and auth |
| Failed assistant output enters future prompts | History retains failed content for retry; prompts query completed messages only; broken/truncated/canceled responses stay failed |
| Arbitrary custom model egress | Exact operator-controlled HTTPS host allowlist, URL restrictions, no redirects, bounded input/output and timeout; gateway maps sanitized upstream errors |
| Agent-scoped storage read as user-wide memories | Retrieval, preference, listing and mutation use an explicit Agent/Cow scope |
| Memory extraction/deduplication are too weak | Extract individual user assertions, skip questions/negative consent, normalize text/punctuation/prefixes for duplicate detection; never infer facts from assistant output |
| Memory update contract has no route / source always null | Authenticated PATCH honors ownership and validation; GET returns live provenance and null for deleted sources |
| Admin insecure cookies and export/middleware mismatch | Production Secure/HttpOnly cookies and server runtime; use Next proxy convention and actual refresh TTLs; preserve session on transient network errors |
| API build / automated checks missing | API dry-run build, root test command and CI lint/types/test/build; isolated cookie/rotation/ownership/stream/client/proxy/migration checks |
| Raw-SQL local migration scripts | D1 tracked migrations, repeatable pending-only application; refuse unbaselined legacy databases before changes |
| Route/deployment documentation drift | Inventory matches registered routes; OAuth/account placeholders removed; document real Web/Admin deployment and migration transition |

Existing product behavior to preserve: streamed text, completed-turn replay, stop/retry, ownership checks, tied pagination cursors, per-Cow cross-conversation memory, memory-off behavior, retained independent memories after conversation deletion, static Web export and browser-local theme/custom model settings.

Validation commands: `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm build`, `git diff --check`. Authentication and chat tests use in-memory D1 and mocked model responses. Migration tests use fresh temporary persistence directories. Build performs a dry run and deployment output checks; it does not publish.

Validation completed on 2026-11-30: all five commands passed. Web production output contains the Pages proxy and routing file; its forwarding checks cover request bodies, filtered cookies, partial streaming, redirect rejection and static assets. API builds only with Wrangler's production dry run.

Standards review: three correctness findings and one possible duplicated-rule smell were addressed. Memory extraction now checks question punctuation per sentence and honors refusal across the whole turn; Admin refresh works after the browser removes an expired access cookie; memory prefix parsing uses one shared rule. No documented-standard violations were found.

Spec review: three findings were addressed (two overlap with Standards). Failed assistant output remains stored when a retry cannot reach the model, and a successful retry replaces it once. Regression coverage also verifies that length-limited responses retain failed status and available partial text. No outstanding findings remain from these two reviews.

Deployment requirements: ship Web with its Pages Worker and API together; users log in again after migration. Admin now needs a Next runtime and cannot be deployed as only static Pages assets. Reconcile legacy raw-SQL databases' verified migration history before using the tracked runner. No SQL schema migration was added by this repair.

Deployment follow-up: the API, Web and Admin were subsequently published on 2026-11-30, and the previously pending production migrations were applied. See [the deployment record](deployment-20261130.md) for versions, verification, runtime configuration and the custom-domain DNS issue. The scope and validation statements above describe the original repair commit.
