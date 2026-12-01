# ACT Phase 1B — Implementation Plan

**Status:** Phase 1B.1 is committed as `371de9d`. Phase 1B.2B-Core is committed as `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. Abuse Protection Stages 1–5 are implemented in the working tree and are not committed. Stage 6 contract and documentation is in progress in that same uncommitted tree. No production rollout is approved.
**Date:** 1 December 2026  
**Sources:** `docs/requirements/permission-matrix.md`, `docs/requirements/requirements-and-architecture.md`, `docs/architecture/phase-1-technical-design.md`, and `docs/architecture/phase-1-authentication-policy.md`.

The authentication policy is the approval record for login, tokens, hashing, session behavior, and Abuse Protection. This plan follows that record. `docs/architecture/phase-1-technical-design.md` is not modified. This alignment updates documentation only. It does not modify application code, Prisma schema, migrations, or Phase 0.

## 1. Decision register

Approving a technical decision does not add a cell to the permission matrix. Status here matches the authentication policy. Unresolved rows have no chosen value.

| ID | Decision | Status |
|----|----------|--------|
| TD-1 | One user has one role. | Approved |
| TD-2 | The initial Super Admin is created by a one-time bootstrap command. The command must not log the password or a token. | Approved |
| TD-3 | User status is `active` or `inactive` only. | Approved |
| TD-4 | Password hashing uses Argon2id with 19 MiB of memory, 2 iterations, and parallelism 1. | Approved |
| TD-5 | The access token is a JWT. It carries the user id and token type `access`, not the role or the permission list. Lifetime is 15 minutes. | Approved |
| TD-6 | The refresh token is opaque and stored only as a hash. | Approved |
| TD-7 | Refresh tokens rotate on every successful refresh. Rotation does not extend the 12-hour absolute expiry measured from login. | Approved |
| TD-8 | Logout revokes only the presented refresh token. | Approved |
| TD-9 | Permission evaluation reads the current database rows on every protected request. | Approved |
| TD-10 | Automatic account lockout, or a `locked` user status. | Rejected |
| DD-1 | Access-token lifetime is 15 minutes. | Approved |
| DD-2 | Refresh-token absolute lifetime is 12 hours from login. | Approved |
| DD-3 | Phase 1 returns the refresh token in JSON. There is no cookie. | Approved for Phase 1 |
| DD-4 | Cookie attributes. | Rejected for Phase 1. Production cookie confirmation stays unresolved. |
| DD-5 | CORS stays an explicit allowlist with `credentials: false` and no wildcard origin. | Approved |
| DD-6 | Production domain, certificate, proxy, and VPN. | Unresolved. Open questions 9 and 10. |
| DD-7 | One IP is limited to 30 login requests in a rolling 15 minutes. The over-limit response is HTTP 429 with a recalculated `Retry-After`. | Approved and implemented in the uncommitted Abuse Protection tree. |
| DD-8 | Per-email control is a progressive delay of 0, 1, 2, 4, and 8 seconds, capped at 8 seconds, keyed by the normalized email. Counters are shared Redis keys updated by atomic Lua operations. | Approved and implemented in the uncommitted Abuse Protection tree. |

Phase 1 transport is JSON. Requirements section 5.1 still requires a separate production confirmation of storage and cookie policy when the domain exists. DD-3 does not close that confirmation.

Password complexity, password reset, and security-audit retention stay unresolved. This plan does not choose them.

## 2. Implementation tasks

### Phase 1B.1 — Database and permission foundation

**Status:** Complete in commit `371de9d`. The migration `20261201160000_phase_1b1_permission_foundation` is not modified. Phase 0 migration `20261201120000_init` is not modified.

The completed work stores one role per user, `active` or `inactive` status, the confirmed permission seed, refresh-token hashes, and security audit rows. It does not implement login.

### Phase 1B.2B-Core — Authentication

**Status:** Committed as `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. Abuse Protection is not part of that commit.

The bootstrap command is `pnpm --filter @act/api bootstrap:super-admin`. It reads `ACT_BOOTSTRAP_EMAIL` and `ACT_BOOTSTRAP_PASSWORD` from the environment, hashes the password, and refuses to create a second Super Admin. It prints neither the password nor the hash.

Endpoints:

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/session` requires the access token, checks that the user is active, and returns permissions loaded from the current database rows. It does not authorize business modules.

No migration was added. Deactivation is `AuthService.deactivateUser` and has no user-management route. The web client keeps tokens in `apps/web/src/features/auth/session-memory.ts`. Production `NODE_ENV` requires an `https` `WEB_ORIGIN` and a `JWT_SECRET` that is not a placeholder.

**Files affected**

- `apps/api/src/auth/auth.module.ts`
- `apps/api/src/auth/auth.controller.ts`
- `apps/api/src/auth/auth.service.ts`
- `apps/api/src/auth/jwt.ts`
- `apps/api/src/auth/password-hasher.ts`
- `apps/api/src/auth/bootstrap-super-admin.ts` and a package script
- `apps/api/src/auth/access-token.guard.ts` for JWT validation and the active-user check
- `apps/api/src/app.module.ts`
- `apps/api/test/auth.e2e-spec.ts`
- `packages/api-client/openapi.json` and the generated client, through the existing OpenAPI command

**Database changes**

- Writes and reads `users.password_hash` and `refresh_tokens`.
- Uses the existing `expires_at` for the 12-hour absolute expiry. No new migration.
- No new permission rows and no throttle table.

**API changes**

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- JSON bodies carry the access token and the refresh token. The response sets no cookie.
- `expiresIn` is `900`.
- Logout returns `204`.

**Security requirements**

- Hash passwords with the approved Argon2id parameters. Never store or log the password.
- Sign and verify the JWT. Reject a missing or `inactive` user on login, refresh, and every protected request.
- Store only the refresh-token hash. A successful refresh claims the row while `revoked_at` is null and inserts the successor in the same transaction, with the original `expires_at`.
- If the presented hash is already revoked, the same transaction revokes every active refresh token for that user and issues nothing.
- Logout revokes only the presented refresh token.
- A new login does not revoke other sessions.
- Unknown email, wrong password, and inactive user return the same `401` body.
- Pino redact paths continue to cover `password`, `token`, `refreshToken`, and `accessToken`.
- The client contract is memory-only: no `localStorage` and no other persistent browser storage. A reload requires login again. This slice does not add a login screen.
- Do not add a password-complexity rule or a lockout. The delay and HTTP 429 belong to Abuse Protection, not to this commit.

**Bootstrap**

- The command creates one Super Admin only when none exists, reads credentials from the environment, and does not log them.

**Unit tests**

- Argon2id verify succeeds and fails without logging the password.
- Refresh rotation revokes the presented hash, keeps the original expiry, and rejects that hash on the next call.
- Reuse revokes every active refresh token for that user and does not issue a pair.
- Logout revocation is idempotent and does not revoke another session's token.

**Integration tests**

- Login, refresh, and logout through Supertest.
- An inactive user receives the same authentication failure as a wrong password.
- A revoked, expired, or unknown refresh token does not issue a new pair.
- Response and log fixtures contain neither the password nor the raw refresh token.
- Login does not set a cookie.

**Acceptance criteria**

- The three routes follow the approved policy.
- `expiresIn` is 900, and refresh expiry is 12 hours from login.
- Abuse Protection is a separate uncommitted slice and is not part of the Core commit.

### Phase 1B.2B-Abuse Protection

**Status:** Stages 1–5 are implemented in the working tree and are not committed. Stage 6 contract and documentation is in progress in that tree. No production rollout is approved.

The implemented login order resolves the client IP, requires Redis `READY`, records the IP request, then validates the body, normalizes the email, allocates an email admission, verifies credentials, and either resets the email counters or records the failure and applies the delay. The delay stays outside the user-row lock.

**Completed behavior**

- 30 login requests per IP per rolling 15 minutes, then HTTP 429 with a ceiling `Retry-After` that is recalculated from the oldest active events.
- Email delay of 0, 1, 2, 4, and 8 seconds, capped at 8 seconds.
- Shared Redis counters and atomic Lua operations. No process-local fallback.
- Fail closed with HTTP 503 while Redis is not `READY` or a required Redis operation fails.
- Recovery states `STARTING`, `RECOVERING`, `READY`, and `FAILED`.
- AOF `appendfsync everysec` and RDB. Recovery does not flush counters.
- Versioned HMAC keys with optional previous-key coverage.
- Trusted proxy CIDR resolution. `TRUSTED_PROXY_HOPS` stays HTTPS-only.
- No automatic account lockout and no `locked` status.
- The same HTTP 401 body for an unknown email, a wrong password, and an inactive user.

**Database changes**

- None. No migration was added.

### Phase 1C — User management

**Files affected**

- `apps/api/src/users/users.module.ts`
- `apps/api/src/users/users.controller.ts`
- `apps/api/src/users/users.service.ts`
- `apps/api/test/users.e2e-spec.ts`

**Database changes**

- Updates `users` and writes `security_audit_events`.
- Deactivation sets `inactive` and revokes that user's active refresh tokens in the same transaction.
- No permission-seed changes and no new migration for the existing user columns.

**API changes**

- `GET /api/v1/users`
- `POST /api/v1/users`
- `PATCH /api/v1/users/:id`
- `POST /api/v1/users/:id/activate`
- `POST /api/v1/users/:id/deactivate`
- `PUT /api/v1/users/:id/role`
- `GET /api/v1/roles`
- Every route requires effective `users.manage`.
- Pagination is server-side. Page size is not chosen here.

**Security requirements**

- The guard uses the evaluator from Phase 1D. It does not compare role names in the controller.
- CS and DOC are not given a `users.manage` row in order to produce a denial.
- Password input is hashed with the approved Argon2id parameters and omitted from responses and audit rows.
- The code does not invent a password-complexity or reset rule.
- Role and status updates check `version` and return `409` on a mismatch.
- Audit and user changes commit or roll back together.
- One user has one role.

**Unit tests**

- A stale version does not write the user or the audit row.
- Deactivation revokes active refresh hashes for that user only.

**Integration tests**

- Admin and Super Admin can create a user and assign one role.
- A caller without `users.manage` receives `403` and the permission table is unchanged.
- The response has no password hash.

**Acceptance criteria**

- User management is available only through the `users.manage` grant confirmed for Admin and Super Admin.
- The implementation does not decide CS or DOC user-management rights.

### Phase 1D — Authorization

**Files affected**

- `apps/api/src/permissions/permission.guard.ts`
- `apps/api/src/permissions/permissions.controller.ts`
- `apps/api/src/auth/access-token.guard.ts`
- `apps/api/test/permissions.e2e-spec.ts`

**Database changes**

- Reads `role_permissions`. Does not add keys.

**API changes**

- `GET /api/v1/permissions` requires effective `security.manage`.
- The body lists confirmed keys only. A role with no row for a key omits that key.
- No Booking, Spare Space, Destination, Cut-off, or DOC Task product route is added.

**Security requirements**

- The access-token guard from Core has already rejected a missing or inactive user.
- The permission guard loads effects from the database for the caller's current role.
- Super Admin evaluation follows section 3.1 of the technical design: direct cells win, inherited grants fill only an empty Super Admin cell, and another role's `deny` does not cancel a Super Admin grant.
- A confirmed `deny` on a shipped check returns `403`.
- A missing row is not written and is not returned as allow or deny.
- Product modules must not import this guard for Booking or Spare Space during Phase 1.

**Unit tests**

- The same evaluator cases as Phase 1B.1, called through the guard.
- Inspection output for `destination_history.export` is `deny` for all four roles.
- Inspection output has no Contact key and no `master_data.manage` key.

**Integration tests**

- Super Admin can call `GET /api/v1/permissions`.
- A role without `security.manage` receives `403`.
- The route table has no `/bookings` or `/spare-space` path.

**Acceptance criteria**

- Authorization for shipped endpoints uses confirmed keys only.
- Booking and Spare Space remain data in the registry, not product guards.

### Phase 1E — Testing and acceptance

**Files affected**

- `apps/api/test/auth.e2e-spec.ts`
- `apps/api/test/users.e2e-spec.ts`
- `apps/api/test/permissions.e2e-spec.ts`
- Existing OpenAPI drift check in `.github/workflows/ci.yml` is reused, not edited in this plan.

**Database changes**

- Tests use the migrated test database. They do not add a migration.

**API changes**

- None beyond the routes in 1B.2B-Core, 1C, and 1D. Abuse Protection adds login responses HTTP 400, 401, 429, and 503 on the existing login route. It does not add a route.

**Security requirements**

- The suite fails if a log or audit assertion sees a password, access token, or refresh token.
- The suite fails if a **ยังไม่ระบุ** cell is present as `manage`, `view`, or `deny`.
- The suite fails if Authentication Core adds a lockout. Abuse Protection's delay and HTTP 429 are covered by their own tests.

**Unit tests**

- Run the evaluator suite from 1B.1 and 1D.

**Integration tests**

- Run the auth, user, and permission Supertest suites.
- Run the existing health suite to confirm Phase 0 still passes.

**Acceptance criteria**

- `pnpm --filter @act/api test` passes.
- OpenAPI generation does not drift.
- Playwright is not added.
- No Phase 0 route contract changes except the new Phase 1 routes.

## 3. Permission audit

The seed checked here is the table in section 3.1 of `docs/architecture/phase-1-technical-design.md`. This plan does not change that table.

| Matrix row | Seed | Audit |
|------------|------|-------|
| System Settings | Super Admin `system_settings.manage` | Direct Super Admin grant. Other roles have no row. |
| Security | Super Admin `security.manage` | Direct Super Admin grant. Other roles have no row. |
| Database | Super Admin `database.manage` | Direct Super Admin grant. Other roles have no row. |
| Users | Super Admin and Admin `users.manage` | Direct Super Admin grant. CS and DOC have no row. |
| Master Data | No key | No `master_data.manage`. |
| Customer | Super Admin, Admin, and CS `customer.manage` | DOC has no row. |
| Booking view | Super Admin, Admin, and CS `manage`; DOC `view` | Super Admin's direct **จัดการ** is kept. |
| Booking update | Super Admin, Admin, and CS `manage`; DOC `deny` | DOC `deny` is not copied onto Super Admin. |
| Spare Space view | Super Admin, Admin, and CS `manage`; DOC `view` | Super Admin's direct **จัดการ** is kept. |
| Spare Space update | Super Admin, Admin, and CS `manage`; DOC `deny` | DOC `deny` is not copied onto Super Admin. |
| Destination add and edit | `destination.create_update` `manage` for all four | Delete is not included. |
| Destination import/export | Super Admin and Admin `manage`; CS and DOC `deny` | Super Admin grant is direct, so the other denials do not apply to Super Admin. |
| Destination history view | `view` for all four | Direct Super Admin **ดู** is kept. |
| Destination history export | `deny` for all four | Explicit Super Admin **ไม่มี** is preserved. |
| Cut-off create, edit, delete | `cutoff.create`, `cutoff.update`, `cutoff.delete` | Separate keys. No `cutoff.manage`. |
| DOC Tasks | Super Admin and DOC `doc_task.manage` | Admin and CS have no row. |
| Notification settings | Super Admin and Admin `notification_settings.manage` | CS and DOC have no row. |

Critical checks:

- Super Admin explicit permissions take precedence.
- Inheritance of a confirmed grant happens only when Super Admin has no direct cell.
- Explicit Super Admin denials remain, including `destination_history.export`.
- Missing cells create no permission row.
- Cut-off uses separate create, update, and delete keys.
- There is no broad `master_data.manage` permission.
- DOC Contact remains unresolved.
- Phase 1 does not add Booking or Spare Space product guards.

## 4. Blockers before implementation

Phase 1B.2B-Core is committed as `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`.

Phase 1B.2B-Abuse Protection Stages 1–5 are implemented and are not committed. Stage 6 is in progress. No production rollout is approved. Account lockout and a `locked` status stay rejected. Staging and production Redis, TLS, ACL, proxy CIDRs, and HMAC secrets remain environment-specific, as recorded in the authentication policy.

These remain unresolved and must not be invented during Core:

- Password complexity and password reset.
- Security-audit retention.
- Production domain, certificate, proxy, and VPN, which are open questions 9 and 10.
- Production cookie confirmation required by requirements section 5.1.
- CS and DOC user-management rights.
- DOC Contact, which is open question 13.

## 5. Sequence

1. Phase 1B.1 is already committed.
2. Phase 1B.2B-Core is committed as `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`.
3. Phase 1B.2B-Abuse Protection Stages 1–5 are implemented and are not committed. Stage 6 contract and documentation is in progress. No production rollout is approved.
4. Phase 1C user management.
5. Phase 1D authorization beyond the active-user check.
6. Phase 1E acceptance, including the existing health suite.

## 6. Files in this alignment

| File | Action |
|------|--------|
| `docs/architecture/phase-1-authentication-policy.md` | Records the committed Core policy and the implemented, uncommitted Abuse Protection behavior, including deployment inputs. |
| `docs/architecture/phase-1-implementation-plan.md` | Records that Core is committed and that Abuse Protection Stages 1–5 are uncommitted while Stage 6 is in progress. |
| `docs/architecture/phase-1-technical-design.md` | Not modified. |
| `docs/requirements/permission-matrix.md` | Not modified. |

Phase 0 and both existing migrations were not modified. No new migration was added.
