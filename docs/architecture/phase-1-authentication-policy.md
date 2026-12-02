# Phase 1B.2A — Authentication and Security Policy

**Status:** Authentication Core is committed as `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. Abuse Protection Stages 1–6, including the API contract, are committed as `e003a989a68b37105a0f598f27217ae2e3f9c91c`. This document does not approve a production rollout.
**Baseline:** Phase 1B.1 commit `371de9d481d80be643692ea683bf5aad8626df57`, Authentication Core commit `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`, and Abuse Protection commit `e003a989a68b37105a0f598f27217ae2e3f9c91c` on `feat/phase-0-foundation`. Those commits, their migrations, the permission matrix, and Phase 0 are unchanged by the 2 December 2026 documentation reconciliation.
**Sources:** `docs/requirements/requirements-and-architecture.md`, `docs/requirements/permission-matrix.md`, `docs/architecture/phase-1-technical-design.md`, `docs/architecture/phase-1-implementation-plan.md`, and the Phase 0 API configuration.

The technical design records the approved decisions in this policy as approved. Items that remain unresolved stay unresolved there. Phase 1C is committed as `1935551e6c4da1cc83d60e56d9a6923f1a1891d0`, `046272b4303af578f42ea218a4423ffee09678d6`, `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`, and `31df0805dfb6d87f2acd5d27fe6e9fdcf51c2169`. Those commits add no migration. Their production rollout is not approved.

| Label | Meaning |
|-------|---------|
| Approved | Accepted for the behavior recorded here. |
| Implemented | Present in the named commit. Implementation does not grant production approval. |
| Rejected | Not accepted. Do not implement it. |
| Unresolved | Open. No value is chosen here. |
| Production approval | A separate approval required before a production deployment. It is not granted by this policy. |

## 1. What Phase 0 already does

- The browser calls the API directly. Development uses `http://localhost:3000` for the web app and `http://localhost:3001` for the API.
- CORS allows only `WEB_ORIGIN` and sets `credentials: false`.
- Pino redacts `authorization`, `cookie`, `password`, `token`, `refreshToken`, `accessToken`, and `secret`.
- Requirements section 5.1 confirms email and password login, a JWT access token, a refresh token, backend validation, and logout that revokes the refresh token.
- That section still requires a production confirmation of refresh-token storage and cookie policy when the production domain exists. Phase 1 JSON transport does not close that confirmation.
- Open questions 9 and 10 stay open. No production host, certificate, proxy, or VPN is chosen.

## 2. Decision register

### 2.1 Approved

These rows are approved. They are not business-rule changes beyond the requirement each one implements. A production rollout still needs a separate approval.

| ID | Decision |
|----|----------|
| AD-1 | One user has one role. |
| AD-2 | The first Super Admin is created by a one-time bootstrap command. The command must not log the password or a token. |
| AD-3 | User status is `active` or `inactive` only. |
| AD-4 | Passwords are hashed with Argon2id. |
| AD-5 | The access token is a signed JWT. The API validates it. It carries the user id and token type `access`. It does not carry the role or the permission list. |
| AD-6 | The refresh token is an opaque random value. The database stores only its hash. |
| AD-7 | Every successful refresh rotates the refresh token. |
| AD-8 | Logout revokes only the presented refresh token. |
| AD-9 | Every protected request reads current permissions from the database. |
| R-1 | Access JWT lifetime is 15 minutes. Refresh-token absolute lifetime is 12 hours from login. Rotation does not extend that expiry. |
| R-2 | Phase 1 returns both tokens in JSON. Both are memory-only. The client must not use `localStorage` or other persistent browser storage. A reload requires login again. Production transport requires HTTPS. |
| R-3 | Phase 1 sets no authentication cookie. |
| R-4 | CORS uses an explicit allowlist, `credentials: false`, and no wildcard origin. No production origin is invented. |
| R-6 | Reuse of a revoked refresh token revokes all active refresh tokens for that user. That handling is atomic and issues no new pair. User-management deactivation revokes that user's refresh tokens whose `revoked_at` is null. Every protected request checks that the user is `active`. Concurrent sessions are allowed. |
| R-8 | Argon2id uses 19 MiB of memory, 2 iterations, and parallelism 1. |
| R-5 ceiling | One IP is limited to 30 login requests in a rolling 15 minutes. Request 31 and later returns HTTP 429 with `Retry-After`. This is not an account lock and not a user status. A successful login does not reset the IP counter. |
| R-5 mechanism | Failed credential attempts for a normalized email use a progressive delay. Sequence 1 waits 0 seconds, 2 waits 1 second, 3 waits 2 seconds, 4 waits 4 seconds, and 5 and above stay at 8 seconds. A successful login resets the active and previous email counters. |
| AP-1 | Login counters live in shared Redis. IP admission, email admission, email failure recording, and email reset are atomic Lua operations. There is no process-local counter. |
| AP-2 | Login requires Redis state `READY`. `STARTING`, `RECOVERING`, `FAILED`, an unavailable Redis, a Redis authentication failure, an operation failure, an out-of-memory error, or a script error returns HTTP 503 `{ statusCode: 503, message: "Service unavailable" }`. The body contains no host, credential, or internal error. |
| AP-3 | Redis recovery states are `STARTING`, `RECOVERING`, `READY`, and `FAILED`. `READY` requires a successful `PING`, `loading` 0, AOF enabled, `aof_last_write_status` ok, and `rdb_last_bgsave_status` ok. Recovery does not flush counters. |
| AP-4 | Persistence is AOF with `appendfsync everysec`, plus RDB. `appendfsync everysec` can lose about the last second of writes. Counters that are still inside their rolling window are restored. |
| AP-5 | Email counter keys use HMAC-SHA256 of the normalized email. One active key version and an optional previous key are supported. The HMAC secret is separate from `JWT_SECRET`. Rotation is manual. A successful login deletes both email keys. |
| AP-6 | Client IP uses `TRUSTED_PROXY_CIDRS`. An untrusted peer uses the TCP address and ignores forwarding headers. A trusted peer walks `X-Forwarded-For` from the right and skips only listed proxies. `X-Real-IP` is never used. `TRUSTED_PROXY_HOPS` remains only for HTTPS. A missing, empty, malformed, or all-trusted chain returns HTTP 400 `{ statusCode: 400, message: "Invalid request" }` before credential verification. |
| AP-7 | The IP limit response is `{ statusCode: 429, message: "Too many requests" }`. `Retry-After` is the ceiling, in whole seconds, of the time until enough of the oldest active IP events expire for another request to fit. It is recalculated on every rejection. It is not a fixed 15-minute lock. An IP rejection does not record an email failure. |
| AP-8 | Unknown email, incorrect password, and inactive user return `{ statusCode: 401, message: "Invalid email or password" }`. |
| UM-1 | The user list defaults to page 1 and 20 items, sorted by `email ASC` and then `id ASC`. Phase 1C commit `1935551e6c4da1cc83d60e56d9a6923f1a1891d0` implements this default. A maximum page size remains unresolved. |

### 2.2 Rejected

| ID | Decision |
|----|----------|
| R-5 lock | Automatic account lockout, including a temporary block that prevents login after repeated failures. |
| AD-3 boundary | A `locked` user status. Status remains `active` or `inactive` only. |
| R-3 | Cookies in Phase 1, including an HttpOnly refresh cookie. |
| Session alternative | An access-token denylist. Logout does not revoke the JWT. It remains valid until the 15-minute expiry. |
| Session alternative | Forced single-session login. A new login does not have to revoke other refresh tokens. |

### 2.3 Unresolved

No value is chosen for any row. A number or mechanism that is not in section 2.1 must not be copied into code.

| Item | Why it stays open |
|------|-------------------|
| Password complexity, expiry, and administrator or self-service reset | Not specified. No complexity rule is created here. |
| Security-audit retention | Not specified. Destination history retention is not reused. |
| Production domain, certificate, proxy, and VPN | Open questions 9 and 10. Requirements section 4.2 is only an initial direction. |
| Production cookie confirmation | Requirements section 5.1. Phase 1 uses JSON and does not close this confirmation. |
| Who besides Super Admin and Admin may manage users | CS and DOC remain **ยังไม่ระบุ**. |
| Maximum user-list page size | Not specified. The default page size and sort are approved as UM-1. |
| Staging and production Redis host, port, ACL credentials, trusted proxy CIDRs, and HMAC secrets | Section 6 names local and CI values only. It does not name the staging or production secrets or ranges. |
| Abuse Protection production rollout | The behavior is committed as `e003a989a68b37105a0f598f27217ae2e3f9c91c`. Deployment beyond local development and CI has no approval. |
| DOC Contact permission | Open question 13. |

Confirmed rules that stay in force:

- Unknown email, wrong password, and inactive user return the same authentication failure.
- A missing permission stays missing. It is not stored or treated as `deny`.
- The frontend is not the security boundary.
- Passwords, access tokens, and refresh tokens stay out of logs and audit rows.

## 3. Approved behavior

Login returns a JWT that expires in 15 minutes and an opaque refresh token whose `expires_at` is 12 hours after that login. Each replacement stores that same `expires_at`. The existing column is sufficient. This policy adds no migration.

The API returns both tokens in JSON and sets no cookie. A client keeps them in memory only. Reload requires a new login. Development CORS stays the Phase 0 allowlist with `credentials: false`. Production use requires HTTPS. This phase does not choose a host or a certificate.

A successful refresh claims the presented token only while `revoked_at` is null, revokes it, and inserts the successor in the same transaction. If that claim updates no row and the hash is already revoked, the same transaction revokes every still-active refresh token for that user and inserts nothing. Unknown and expired tokens also insert nothing. Overlapping refreshes of one token have one winner. The loser is reuse and ends that user's other active sessions, including the winner's new token.

Logout revokes only the presented refresh token and returns `204` even when it was already revoked. User-management deactivation, in one transaction, sets `inactive`, revokes that user's refresh tokens whose `revoked_at` is null, checks `version`, increments `version` once, and writes one security audit event. That route is Phase 1C. `AuthService.deactivateUser` remains the earlier method: it sets `inactive` and revokes unrevoked refresh tokens, and it does not increment `version` or write an audit event. Login and refresh for an inactive user use the generic authentication failure.

Every protected request loads the user, rejects a missing or `inactive` user, and evaluates permissions from current database rows. A role change applies on the next request. Outstanding tokens are not rewritten. More than one active refresh token per user is allowed.

Argon2id uses 19 MiB, 2 iterations, and parallelism 1. There is no locked status and no automatic account lockout.

### 3.1 Abuse protection

Login counts every request that has a resolved client IP, including a body that later fails validation. The IP limit is 30 requests in a rolling 15 minutes. The email delay applies only after that admission, and only to a credential failure. The delay is applied outside the database transaction and outside the user-row lock. JWT lifetime, refresh-token lifetime, refresh rotation, logout, deactivation, and permission resolution stay as approved in section 2.1.

Invalid request bodies and an invalid trusted forwarding chain both use HTTP 400 `{ statusCode: 400, message: "Invalid request" }`. The forwarding-chain failure happens before Redis admission and before credential verification.

## 4. Remaining blockers

Authentication Core is committed as `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. Abuse Protection Stages 1–6 are committed as `e003a989a68b37105a0f598f27217ae2e3f9c91c`. Neither commit approves a production rollout.

| Blocker | What it stops |
|---------|----------------|
| No production rollout approval | Deploying Abuse Protection beyond local development and CI. |
| Open questions 9 and 10 | Production domain, VPN, proxy, and certificate. They do not block local login. |
| Password complexity and reset | Nothing in Core or Abuse Protection, provided the code does not invent a complexity rule. |
| Audit retention | A retention job. It does not block writing an audit row. |

## 5. Out of scope

- Schema changes, new migrations, and edits to Phase 1B.1 or Phase 0.
- A production hostname, certificate, reverse proxy, firewall, or VPN.
- Password complexity, password reset, and audit retention.
- Booking, Spare Space, and any other product module.
- A production rollout of Abuse Protection.

## 6. Deployment configuration

The repository does not choose staging or production values. `.env.example` contains placeholders only.

| Input | Local development | CI | Staging and production |
|-------|-------------------|----|------------------------|
| Redis host and port | Compose service `redis` publishes `6379`. API tests use `127.0.0.1` and `6379` when `REDIS_HOST` is unset. Login returns HTTP 503 when Redis is unset or not `READY`. | `REDIS_HOST=127.0.0.1` and `REDIS_PORT=6379`. CI starts `redis:7-alpine` on that port. | Supplied by that environment. This repository does not name the host or port. |
| Redis TLS | Unset or `false`. | Unset. The CI container is plain TCP. | Production requires `REDIS_TLS=true` whenever Redis is configured. Staging must set the value that matches its network. |
| Redis ACL username and password | The local Compose Redis has neither. | The CI Redis has neither. | Supplied by that environment. Do not commit them. |
| Trusted proxy CIDRs | Empty. The TCP peer is the client. | Empty. | The real proxy ranges for that environment. Do not invent them. `TRUSTED_PROXY_HOPS` stays the HTTPS hop count and is not the client-IP allowlist. |
| Active HMAC key version | `ABUSE_HMAC_ACTIVE_KEY_VERSION=1` in `.env.example`. | `1`. | `1` or `2`, chosen when the key is created. |
| HMAC secrets | `.env.example` uses the placeholder `replace-with-a-random-abuse-hmac-secret-00`. It is not a production secret. | `test-only-abuse-hmac-secret-not-for-production`. | A secret of at least 32 characters, different from `JWT_SECRET`. Production rejects the test secret and the example placeholder. Set `ABUSE_HMAC_SECRET_V2` only while the previous key must still match counters. Rotation is manual. |
| AOF and RDB | Compose runs `--appendonly yes --appendfsync everysec` and `--save 3600 1 --save 300 100 --save 60 10000`. | The same server arguments. | The same persistence requirements. `appendfsync everysec` can lose about the last second of writes. |
| Readiness | Login stays unavailable until recovery reaches `READY`. Recovery does not flush counters. | The same rule. Tests fail if Redis does not become `READY`. | The same rule. A failed operation does not fall back to a process-local counter. |
