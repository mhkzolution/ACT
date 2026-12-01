# ACT Phase 1B — Implementation Plan

**Status:** Preparation only. Waiting for implementation approval.  
**Date:** 1 December 2026  
**Sources:** `docs/requirements/permission-matrix.md`, `docs/requirements/requirements-and-architecture.md`, and `docs/architecture/phase-1-technical-design.md`.

This plan does not modify application code, Prisma schema, migrations, tests, or Phase 0. It does not change confirmed requirements. `docs/architecture/phase-1-technical-design.md` is unchanged: the decisions below are proposed, not approved.

## 1. Decision register

These ten items are proposed technical defaults for V1. They are not confirmed business requirements. Approving one of them does not add a cell to the permission matrix.

| ID | Proposal | Status | Notes |
|----|----------|--------|-------|
| TD-1 | One user has one role. | Proposed technical decision | Not stated in the requirements. Blocks the `users.role_id` column. |
| TD-2 | The initial Super Admin is created by a one-time bootstrap command. | Proposed technical decision | Not a confirmed business rule. The command must not log the password or token. |
| TD-3 | User status is `active` or `inactive`. | Proposed technical decision | Matches the master Active/Inactive pattern. The matrix does not define the user lifecycle. |
| TD-4 | Password hashing uses Argon2id. | Proposed technical decision | The requirements require a one-way secret check and do not name an algorithm. |
| TD-5 | The access token is a JWT. | Proposed technical decision | This matches the already confirmed requirement to use a JWT access token. It does not add a new business rule. |
| TD-6 | The refresh token is opaque and stored only as a hash. | Proposed technical decision | Supports the confirmed rule that logout can revoke a refresh token. |
| TD-7 | Refresh tokens rotate on every refresh. | Proposed technical decision | Not required by the requirements text. |
| TD-8 | Logout revokes the refresh token. | Proposed technical decision | This matches the already confirmed logout and revocation rule. It does not add a new business rule. |
| TD-9 | Permission evaluation reads the current database rows. | Proposed technical decision | Keeps the access token free of a permission list. A role change applies on the next request. |
| TD-10 | Brute-force protection uses rate limiting and a temporary lockout. | Proposed technical decision | The limit, the window, and the lockout duration are not specified. This plan does not choose them. Lockout is not a new user status. |

### Deployment-dependent decisions left unresolved

No value is chosen for any of these.

| ID | Decision | Why it stays open |
|----|----------|-------------------|
| DD-1 | Access-token lifetime | Not specified. |
| DD-2 | Refresh-token lifetime | Not specified. |
| DD-3 | Refresh token in a cookie or in JSON | Requirements section 5.1 defers storage until the production domain architecture exists. |
| DD-4 | Cookie attributes | Depends on DD-3 and the production domain. |
| DD-5 | CORS `credentials` | Phase 0 sets `credentials: false`. A credentialed cookie would conflict with that setting. |
| DD-6 | Production domain and VPN | Open questions 9 and 10. |

Phase 1B.2 cannot set `expiresIn` or a cookie until DD-1, DD-2, and DD-3 are decided. The plan does not fill those gaps.

## 2. Implementation tasks

Tasks assume the proposed decisions they name have been approved. They do not assume values for DD-1 through DD-6.

### Phase 1B.1 — Database and permission foundation

**Files affected**

- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/<new>/migration.sql`
- `apps/api/src/permissions/permission-evaluator.ts`
- `apps/api/src/permissions/permission-evaluator.test.ts`
- `apps/api/src/permissions/permissions.module.ts`

**Database changes**

- Add `roles`, `permissions`, `role_permissions`, `users`, `refresh_tokens`, and `security_audit_events` as specified in the Phase 1A design.
- Seed the four roles: `SUPER_ADMIN`, `ADMIN`, `CS`, `DOC`.
- Seed only the keys and effects in the Phase 1A permission table.
- `users.role_id` is included only if TD-1 is approved.
- `users.status` is limited to `active` and `inactive` only if TD-3 is approved.
- Do not edit migration `20261201120000_init`.

**API changes**

- None.

**Security requirements**

- Seed `destination_history.export` as `deny` for all four roles.
- Do not insert a row for a **ยังไม่ระบุ** cell.
- Do not create `master_data.manage`, `cutoff.manage`, or a Contact key.
- Password hashes and token hashes are the only secret columns. The migration does not insert a password.

**Unit tests**

- Super Admin direct `manage` on `booking.update` stays `manage` when DOC's row is `deny`.
- Super Admin direct `deny` on `destination_history.export` stays `deny`.
- A missing key returns no effect and does not write a row.
- `cutoff.create` does not satisfy `cutoff.update` or `cutoff.delete`.
- `manage` on `booking.view` satisfies a view check and does not satisfy `booking.update`.

**Integration tests**

- After migrate and seed, the permission table matches the audit in section 3.
- No Booking or Spare Space route exists.

**Acceptance criteria**

- The seed matches section 3 of this plan and section 3.1 of the technical design.
- CS and DOC have no `users.manage` row.
- Open question 13 is still unrepresented.

### Phase 1B.2 — Authentication

**Files affected**

- `apps/api/src/auth/auth.module.ts`
- `apps/api/src/auth/auth.controller.ts`
- `apps/api/src/auth/auth.service.ts`
- `apps/api/src/auth/jwt.ts`
- `apps/api/src/auth/password-hasher.ts`
- `apps/api/src/config/env.schema.ts` only for variables whose values are already decided
- `apps/api/src/app.module.ts`
- `apps/api/test/auth.e2e-spec.ts`
- `packages/api-client/openapi.json` and generated client, through the existing OpenAPI command

**Database changes**

- Writes and reads `users.password_hash` and `refresh_tokens`.
- No new permission rows.

**API changes**

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- Contracts follow section 3.6 of the technical design.
- The refresh field stays in JSON only if DD-3 later selects JSON. If DD-3 selects a cookie, the JSON field is omitted and cookie attributes come from DD-4. This task does not choose.

**Security requirements**

- TD-4: hash passwords with Argon2id. Never store or log the password.
- TD-5: sign and verify a JWT access token. The token carries the user id and token type, not the permission list.
- TD-6: store only a hash of the opaque refresh token.
- TD-7: refresh revokes the presented token and stores a new hash before responding.
- TD-8: logout revokes the presented refresh token and returns `204`.
- Unknown email, wrong password, and inactive user return the same `401` body.
- Pino redact paths continue to cover `password`, `token`, `refreshToken`, and `accessToken`.
- TD-10: add rate limiting and a temporary lockout that is not a user-status value. Do not choose the threshold, window, or duration in code until those numbers are supplied. Until they are supplied, this part of the task is blocked.

**Unit tests**

- Argon2id verify succeeds and fails without logging the password.
- Refresh rotation marks the old hash revoked and rejects that hash on the next call.
- Logout revocation is idempotent.

**Integration tests**

- Login, refresh, and logout through Supertest.
- A revoked or unknown refresh token does not issue a new pair.
- Response and log fixtures contain neither the password nor the raw refresh token.

**Acceptance criteria**

- The three authentication routes match the approved contract.
- `expiresIn` is present only after DD-1 provides a lifetime. The plan does not set that number.
- Brute-force numbers are not hardcoded.

**Bootstrap, if TD-2 is approved**

- Add `apps/api/src/auth/bootstrap-super-admin.ts` and a package script.
- The command creates one Super Admin only when none exists, reads credentials from the environment, and does not log them.
- If TD-2 is not approved, this command is not part of the task.

### Phase 1C — User management

**Files affected**

- `apps/api/src/users/users.module.ts`
- `apps/api/src/users/users.controller.ts`
- `apps/api/src/users/users.service.ts`
- `apps/api/test/users.e2e-spec.ts`

**Database changes**

- Updates `users` and writes `security_audit_events`.
- Deactivation revokes that user's refresh tokens in the same transaction when TD-3 is approved.
- No permission-seed changes.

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
- Password input is hashed with Argon2id and omitted from responses and audit rows.
- Role and status updates check `version` and return `409` on a mismatch.
- Audit and user changes commit or roll back together.

**Unit tests**

- A stale version does not write the user or the audit row.
- Deactivation revokes active refresh hashes for that user only.

**Integration tests**

- Admin and Super Admin can create a user and assign one role when TD-1 is approved.
- A caller without `users.manage` receives `403` and the permission table is unchanged.
- The response has no password hash.

**Acceptance criteria**

- User management is available only through the `users.manage` grant confirmed for Admin and Super Admin.
- The implementation does not decide CS or DOC user-management rights.
- Single-role behavior is implemented only after TD-1 is approved.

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

- TD-9: the guard loads effects from the database for the caller's current role.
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
- `apps/api/src/permissions/permission-evaluator.test.ts`
- Existing OpenAPI drift check in `.github/workflows/ci.yml` is reused, not edited in this plan.

**Database changes**

- Tests use the migrated test database. They do not add a migration.

**API changes**

- None beyond the routes in 1B.2, 1C, and 1D.

**Security requirements**

- The suite fails if a log or audit assertion sees a password, access token, or refresh token.
- The suite fails if a **ยังไม่ระบุ** cell is present as `manage`, `view`, or `deny`.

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

Implementation of a task that depends on a proposed decision waits until that decision is approved. These items are still blockers:

- TD-1 before the single-role column and role-assignment API are treated as final.
- TD-2 before the bootstrap command is added.
- TD-3 before active/inactive behavior is implemented.
- TD-4 before password hashing is implemented.
- TD-7 before refresh rotation is implemented.
- TD-10's missing limit, window, and lockout duration. The plan does not invent them.
- DD-1 and DD-2 before any token lifetime is configured.
- DD-3, DD-4, and DD-5 before the refresh token is placed in a cookie or CORS credentials change.
- DD-6 before production network authentication is designed.

TD-5, TD-6, TD-8, and TD-9 can be implemented as the technical shape of rules the requirements already state, after this plan is approved. They are still listed as proposed technical decisions so they are not mistaken for new business rules.

## 5. Files in this preparation step

| File | Action |
|------|--------|
| `docs/architecture/phase-1-implementation-plan.md` | Created |
| `docs/architecture/phase-1-technical-design.md` | Not modified. No decision in this plan is approved. |

No application code, Prisma schema, migration, test, or Phase 0 file was modified.
