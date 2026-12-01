# Phase 1B.2A — Authentication and Security Policy

**Status:** Finalized as documentation. This document does not implement authentication and does not authorize Phase 1B.2B.
**Baseline:** Phase 1B.1 commit `371de9d` on `feat/phase-0-foundation`. That commit, its migration, the permission matrix, and Phase 0 are unchanged.
**Sources:** `docs/requirements/requirements-and-architecture.md`, `docs/requirements/permission-matrix.md`, `docs/architecture/phase-1-technical-design.md`, `docs/architecture/phase-1-implementation-plan.md`, and the Phase 0 API configuration.

`docs/architecture/phase-1-technical-design.md` is not edited by this finalization. Where it still says a decision is only proposed, this policy is the later approval record.

| Label | Meaning |
|-------|---------|
| Approved | Accepted. Implementation still waits for a separate approval. |
| Rejected | Not accepted. Do not implement it. |
| Unresolved | Open. No value is chosen here. |

## 1. What Phase 0 already does

- The browser calls the API directly. Development uses `http://localhost:3000` for the web app and `http://localhost:3001` for the API.
- CORS allows only `WEB_ORIGIN` and sets `credentials: false`.
- Pino redacts `authorization`, `cookie`, `password`, `token`, `refreshToken`, `accessToken`, and `secret`.
- Requirements section 5.1 confirms email and password login, a JWT access token, a refresh token, backend validation, and logout that revokes the refresh token.
- That section still requires a production confirmation of refresh-token storage and cookie policy when the production domain exists. Phase 1 JSON transport does not close that confirmation.
- Open questions 9 and 10 stay open. No production host, certificate, proxy, or VPN is chosen.

## 2. Decision register

### 2.1 Approved

These rows are approved. They are not business-rule changes beyond the requirement each one implements. They do not authorize coding.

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
| R-6 | Reuse of a revoked refresh token revokes all active refresh tokens for that user. That handling is atomic and issues no new pair. Deactivation revokes all refresh tokens for that user. Every protected request checks that the user is `active`. Concurrent sessions are allowed. |
| R-8 | Argon2id uses 19 MiB of memory, 2 iterations, and parallelism 1. |
| R-5 ceiling | One IP is limited to 30 login requests in 15 minutes. This is not an account lock and not a user status. |
| R-5 mechanism | Later per-email throttling is progressive delay keyed by the normalized email. No delay value is approved. |

The IP ceiling cannot be implemented until the unresolved abuse-protection items in section 2.3 are decided. Approving the ceiling does not approve a delay schedule, an HTTP 429 body, or counter storage.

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
| Progressive delay schedule | Per-email throttling has no approved delays. An earlier numeric draft is not part of this policy. |
| HTTP 429 policy | The response after a throttle or the IP ceiling is not specified. |
| Counter storage | No database table, cache, or process memory is chosen. |
| Password complexity, expiry, and administrator or self-service reset | Not specified. No complexity rule is created here. |
| Security-audit retention | Not specified. Destination history retention is not reused. |
| Production domain, certificate, proxy, and VPN | Open questions 9 and 10. Requirements section 4.2 is only an initial direction. |
| Production cookie confirmation | Requirements section 5.1. Phase 1 uses JSON and does not close this confirmation. |
| Who besides Super Admin and Admin may manage users | CS and DOC remain **ยังไม่ระบุ**. |
| User-list page size and sort | Not specified. |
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

Logout revokes only the presented refresh token and returns `204` even when it was already revoked. Deactivation, in one transaction, sets `inactive` and revokes all of that user's active refresh tokens. That endpoint belongs to user management, not to the authentication slice. Login and refresh for an inactive user use the generic authentication failure.

Every protected request loads the user, rejects a missing or `inactive` user, and evaluates permissions from current database rows. A role change applies on the next request. Outstanding tokens are not rewritten. More than one active refresh token per user is allowed.

Argon2id uses 19 MiB, 2 iterations, and parallelism 1. There is no locked status and no account lockout.

## 4. Remaining blockers

Phase 1B.2B is not approved. The implementation plan splits the later work into Core and Abuse Protection. Abuse Protection stays blocked.

| Blocker | What it stops |
|---------|----------------|
| No implementation approval | All authentication code. |
| Progressive delay schedule, HTTP 429 policy, and counter storage | Phase 1B.2B-Abuse Protection, including the approved 30-request IP ceiling. |
| Open questions 9 and 10 | Production domain, VPN, proxy, and certificate. They do not block a later local Core slice. |
| Password complexity and reset | Nothing in Core, provided the code does not invent a complexity rule. |
| Audit retention | A retention job. It does not block writing an audit row. |

## 5. Out of scope

- Login, refresh, logout, JWT signing, password hashing code, the bootstrap command, guards, and user APIs.
- Schema changes, new migrations, and edits to Phase 1B.1 or Phase 0.
- A production hostname, certificate, reverse proxy, firewall, or VPN.
- Abuse-protection code and any unapproved throttle value.
- Booking, Spare Space, and any other product module.
