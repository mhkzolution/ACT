# ACT Phase 1A — Technical Design

**Status:** CLOSED — ACCEPTED WITH LIMITATIONS. Design revised 1 December 2026. Reconciled on 2 December 2026 with committed Phase 1B and Phase 1C, then with Phase 1D commit `de3d053668c2dce8ee9e563cfbca8f75bd7d055f` and Phase 1E commit `dcc11be5b373e04916c1b97e5ed302656274edd1`. The current branch is `main` at `1e9a1b0f362a7abccb4b9634f836c5ab43bcc368`. GitHub Actions workflow CI run `46827060342`, job `verify`, completed with conclusion `success` on that commit. Those commits were made while the branch was named `feat/phase-0-foundation`. No production rollout is approved.
**Date:** 1 December 2026  
**Sources:** `docs/requirements/requirements-and-architecture.md`, `docs/requirements/permission-matrix.md`, and the Phase 0 code.  
**This document does not change application code, Prisma schema, or migrations.**

`permission-matrix.md` is the authoritative permission source from Phase 1 onward. This design does not add business rules. A cell marked **ยังไม่ระบุ** is not stored as allow or deny. Historical question, preserved from this design: open question 13 asked what DOC Contact management was allowed, and this design left it open. The current Contact Master resolution is binding rule 6 in `docs/requirements/permission-matrix.md`: DOC may view Contacts and Contact details, and DOC may not create, edit, change status, or view Contact history.

## 1. Existing architecture

Phase 0 is a pnpm workspace. `@act/web` (Next.js) calls `@act/api` (NestJS) through the generated `@act/api-client`. PostgreSQL 18 is defined in Docker Compose. Prisma 7.10.1 is connected with `@prisma/adapter-pg`.

The API is mounted at `/api` with URI version `1`, so the health check is `GET /api/v1/health`. OpenAPI is exported from the Nest application and the client is generated from that document. CORS allows only `WEB_ORIGIN` and sets `credentials: false`.

Pino redacts `authorization`, `cookie`, `password`, `token`, `refreshToken`, `accessToken`, and `secret`. Unhandled errors return `{ statusCode: 500, message: "Internal server error" }` and log only the error name. The database stores UTC. The web formats timestamps for `Asia/Bangkok`.

Phase 0 left `apps/api/prisma/schema.prisma` with a generator and a PostgreSQL datasource and no models. Migration `20261201120000_init` creates no tables. Phase 1B.1 commit `371de9d481d80be643692ea683bf5aad8626df57` adds roles, permissions, users, refresh tokens, and security audit events in migration `20261201160000_phase_1b1_permission_foundation`. Phase 1C adds no migration. Playwright is not set up.

Production domain, certificate, proxy, and VPN remain open questions 9 and 10. Phase 1 returns the refresh token in JSON and sets no cookie. Production cookie attributes stay unresolved.

## 2. Confirmed requirements reused

Authentication:

- Login with email and password.
- JWT access token.
- Refresh token.
- The backend validates tokens.
- Logout revokes the refresh token.
- The backend is the security boundary. The frontend does not enforce permissions.

Roles are exactly Super Admin, Admin, CS, and DOC.

Permission rules reused without restatement of each cell:

- Admin manages Booking and Spare Space the same way CS does.
- Super Admin inherits every confirmed permission of Admin, CS, and DOC, and also manages System Settings, Security, and Database.
- DOC can view Booking and Spare Space and cannot edit them.
- Historical Phase 1 statement, 1 December 2026, superseded for Destination: DOC can manage Destination and Cut-off. Destination history can be viewed by every role.
- Current Destination rule, 3 December 2026: DOC is read-only for Destination and can still manage Cut-off. Cut-off is a separate permission. Destination history is permanent and can be viewed by Super Admin and Admin only. CS and DOC cannot view it. The current cells are in `docs/requirements/permission-matrix.md`.
- Destination import and export are confirmed for Admin and Super Admin only, and confirmed absent for CS and DOC.
- Destination history cannot be exported by any role.
- Only matrix marks **จัดการ**, **ดู**, and **ไม่มี** may become stored entries.

Business modules for Booking, Spare Space, Destination, Cut-off, and DOC Tasks are not built in Phase 1. Their confirmed permission keys are registered so later modules can attach a guard without a new permission model.

## 3. Technical architecture

Approved decisions are listed in section 4.1. Unresolved decisions stay in section 4.2.

### 3.1 Permission model

A permission is a stable key, `resource.action`. A role-permission entry exists only for a confirmed matrix cell. The effect is one of:

| Matrix mark | Stored effect |
|-------------|---------------|
| จัดการ | `manage` |
| ดู | `view` |
| ไม่มี | `deny` |
| ยังไม่ระบุ | no row |

`manage` satisfies a `view` check on the same key. `deny` does not satisfy either check. Absence of a row is not an effect.

Super Admin keeps every confirmed cell in the Super Admin column, including an explicit **ไม่มี**. Inheritance adds confirmed `manage` and `view` grants from Admin, CS, and DOC. It does not copy their `deny` rows onto Super Admin when that would contradict a confirmed Super Admin grant.

Evaluation order for Super Admin:

1. Store the Super Admin column as direct entries. `จัดการ` becomes `manage`, `ดู` becomes `view`, and **ไม่มี** becomes `deny`.
2. Inherit `manage` and `view` entries confirmed for Admin, CS, or DOC when Super Admin has no direct entry for that key.
3. When Super Admin already has a direct `manage` or `view` entry, ignore another role's `deny`.
4. When the matrix gives Super Admin **ไม่มี**, keep that direct `deny`. Do not replace it with an inherited grant.
5. When inherited `view` and `manage` both apply and Super Admin has no direct entry, the effective effect is `manage`.

`destination_history.export` is **ไม่มี** for Super Admin, Admin, CS, and DOC. All four roles store `deny`. There is no grant to inherit, and Super Admin's explicit denial stays `deny`.

A later `manage` or `view` cell for Admin, CS, or DOC extends Super Admin only when the Super Admin cell is still **ยังไม่ระบุ**. A later explicit Super Admin **ไม่มี** stays a direct `deny`.

The table below is the Phase 1 permission seed recorded before the 3 December 2026 Destination amendment. It is kept as the historical record. It is not the current permission matrix. Current Destination cells are in `docs/requirements/permission-matrix.md`. A dash means **ยังไม่ระบุ** and is not a row. Super Admin effective is the result after the rules above, applied to this historical seed.

| Key | Super Admin direct | Admin | CS | DOC | Super Admin effective |
|-----|--------------------|-------|----|-----|------------------------|
| `system_settings.manage` | `manage` | — | — | — | `manage` |
| `security.manage` | `manage` | — | — | — | `manage` |
| `database.manage` | `manage` | — | — | — | `manage` |
| `users.manage` | `manage` | `manage` | — | — | `manage` |
| `customer.manage` | `manage` | `manage` | `manage` | — | `manage` |
| `booking.view` | `manage` | `manage` | `manage` | `view` | `manage` |
| `booking.update` | `manage` | `manage` | `manage` | `deny` | `manage` |
| `spare_space.view` | `manage` | `manage` | `manage` | `view` | `manage` |
| `spare_space.update` | `manage` | `manage` | `manage` | `deny` | `manage` |
| `destination.create_update` | `manage` | `manage` | `manage` | `manage` | `manage` |
| `destination.import_export` | `manage` | `manage` | `deny` | `deny` | `manage` |
| `destination_history.view` | `view` | `view` | `view` | `view` | `view` |
| `destination_history.export` | `deny` | `deny` | `deny` | `deny` | `deny` |
| `cutoff.create` | `manage` | `manage` | `manage` | `manage` | `manage` |
| `cutoff.update` | `manage` | `manage` | `manage` | `manage` | `manage` |
| `cutoff.delete` | `manage` | `manage` | `manage` | `manage` | `manage` |
| `doc_task.manage` | `manage` | — | — | `manage` | `manage` |
| `notification_settings.manage` | `manage` | `manage` | — | — | `manage` |

`booking.view` and `spare_space.view` use `manage` for Super Admin, Admin, and CS because those matrix cells are **จัดการ**, which includes viewing. DOC stays `view`. DOC's `deny` on `booking.update` and `spare_space.update` is stored only for DOC. It is not copied onto Super Admin, whose direct cell is `manage`.

`destination.create_update` covers adding and editing ordinary Destination fields. It does not grant deletion, Destination Code editing, or Destination history. The requirements forbid deleting a Destination for every role, so no `destination.delete` key is created.

On 3 December 2026 the Destination implementation amended the seed. DOC `destination.create_update` is deny. `destination.view` is view for all four roles. `destination.code_update` is manage for Super Admin and Admin, and deny for CS and DOC. `destination_history.view` is deny for CS and DOC. Super Admin keeps its own direct grants. The table above is the Phase 1 seed before that amendment. The current cells are in `docs/requirements/permission-matrix.md`.

Cut-off create, edit, and delete are three keys. The matrix confirms all three for every role. `cutoff.create` does not grant edit or delete. None of the three keys grants an action on Booking, Spare Space, Destination, or any other resource. There is no generic `cutoff.manage` key.

Current rule, 6 December 2026: CO-03 denies create, edit, and delete on an inactive Voyage for every role and still allows view. That limit is a business rule on the three existing keys. No `cutoff.view` key is added. FB-04 includes Freight Booking cancellation in `booking.update`. FB-06 sets Admin and CS `doc_task.manage` to manage in the current matrix. FB-07 includes Booking history in `booking.view`. The seed table above is still the Phase 1 seed: Admin and CS remain omitted there for `doc_task.manage`. The current cells are in `docs/requirements/permission-matrix.md` and `docs/requirements/customer-uat-business-decisions-2026-12-06.md`. This seed file is not rewritten. The new-migration reconciliation is specified in `docs/architecture/customer-uat-technical-design.md`.

An effect named `manage` authorizes only the verb in that key. It does not authorize a different verb or a different resource.

The summary row "Master Data" is not a permission key. There is no `master_data.manage` entry. Historical Phase 1 seed statement: Shipper, Consignee, Carrier, Vessel, Voyage, and Contact are not seeded, and DOC Contact stays open question 13. Customer management is stored because that matrix row is specific. The current Master and CRM cells, and the Contact Master resolution of open question 13, are in `docs/requirements/permission-matrix.md`.

A permission key that is not in this list is not created. Adding one later is an insert into `permissions` and `role_permissions` after the matrix is updated. The evaluation function does not change.

```mermaid
flowchart TD
  request[Authenticated request] --> key[Required permission key]
  key --> direct[Load caller role entries]
  direct --> inherit{Role is Super Admin?}
  inherit -->|yes| union[Keep direct Super Admin cells, including deny. Inherit manage and view only where Super Admin has no direct cell]
  inherit -->|no| own[Use only that role's rows]
  union --> decide[Resolve effect]
  own --> decide
  decide --> manage[manage: allow manage and view]
  decide --> view[view: allow view only]
  decide --> deny[deny: refuse]
  decide --> absent[no row: no decision stored]
```

For an endpoint that Phase 1 actually ships, the guard requires a confirmed `manage` or `view` effect that covers the operation. It does not insert a row when the lookup is empty. The matrix cell stays **ยังไม่ระบุ**. Booking and Spare Space guards are not attached in Phase 1 because those modules do not exist yet. Registering their keys does not enforce them.

### 3.2 Authentication

```mermaid
sequenceDiagram
  participant Web as Web
  participant Api as API
  participant Db as PostgreSQL
  Web->>Api: POST /api/v1/auth/login
  Api->>Db: Find user by email
  Api->>Api: Verify password hash
  Api->>Db: Store refresh token hash
  Api-->>Web: Access JWT and refresh token
  Web->>Api: POST /api/v1/auth/refresh
  Api->>Db: Match hash, reject revoked or expired
  Api->>Db: Revoke presented token and store replacement hash
  Api-->>Web: New access JWT and new refresh token
  Web->>Api: POST /api/v1/auth/logout
  Api->>Db: Revoke presented refresh token
  Api-->>Web: 204
```

Login accepts email and password. The comparison uses the password hash only. The stored password is never the original password and is never written to a log.

The access token is a signed JWT. The backend checks the signature, expiry, and token type on protected routes. The JWT carries the user id and a token type of `access`. It does not carry the permission list. Permissions are read from the database so a role change applies on the next request without rewriting issued access tokens. The role id may be omitted from the token for the same reason.

The refresh token is an opaque random value. The database stores only its hash. Logout sets `revoked_at` on that hash. A refresh request revokes the presented token and issues a replacement. A presented token that is already revoked, expired, or unknown is rejected and no new token is issued.

Failed login and failed refresh use the same client-facing authentication error. The response does not say whether the email exists.

Phase 1 returns the refresh token in JSON and sets no cookie. The client keeps it in memory. Production cookie attributes remain unresolved until the production domain architecture is confirmed. Phase 0 CORS uses `credentials: false`. See the decision status below.

### 3.3 User management

Confirmed requirements:

- Admin has `users.manage`. Super Admin's own matrix cell is also `manage`, so the effective result is `manage` without relying on a copied row.
- CS and DOC have no `users.manage` row. That absence is **ยังไม่ระบุ**, not `deny`.
- Login uses email and password, so a user record stores an email and a password hash.
- The actor who creates, edits, or assigns roles must hold effective `users.manage`.

Approved decisions:

- One role per user. Approved as TD-1 and AD-1. The schema uses a single `users.role_id`. Implemented in `371de9d481d80be643692ea683bf5aad8626df57`.
- The first Super Admin is created by a one-time bootstrap command from environment values, only when no Super Admin exists. Those values are not logged. Approved as TD-2 and AD-2. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`.
- User status is `active` or `inactive`. Approved as TD-3 and AD-3. User-management deactivation revokes that user's refresh tokens whose `revoked_at` is null. Implemented in `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`.
- An initial password is accepted when an authorized actor creates a user and is stored as an Argon2id hash. Password complexity, expiry, administrator reset, and self-service change remain unresolved.
- Create, email update, activation, deactivation, and role change lock the user row, check `version`, increment `version` once, and write one security audit row in the same transaction. The audit row records actor, action, target, and time. It does not record a password or a token. Audit retention remains unresolved.

The API examples in section 3.6 show these approved single-role and active-status shapes.

### 3.4 Backend shape

Nest modules:

- `auth` for login, refresh, logout, and the access-token guard. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8` and `e003a989a68b37105a0f598f27217ae2e3f9c91c`.
- `users` for the user-management operations. Implemented in the Phase 1C commits recorded in the implementation plan. `UsersManageGuard` calls `allows` on the effective `users.manage` value loaded for the access token.
- `permissions` for effective-permission evaluation, implemented with the Phase 1B.1 evaluator, and for `GET /api/v1/permissions`, implemented in `de3d053668c2dce8ee9e563cfbca8f75bd7d055f`. `PermissionsController` uses `AccessTokenGuard` and then `PermissionGuard`, with `RequirePermission("security.manage")`. The OpenAPI operationId is `listPermissions`.

`PrismaModule` stays the database access point. User-management authorization does not compare role names. `PermissionGuard` reads `request.auth.permissions` and does not query the database. It checks those values with the existing `allows` function. The access-token path evaluated them with the existing `effectivePermission` function.

Pino redact paths gain any new request fields that can carry a password or token. The existing exception filter stays the source of the public 500 body.

### 3.5 Database

```mermaid
erDiagram
  roles ||--o{ users : assigns
  roles ||--o{ role_permissions : has
  permissions ||--o{ role_permissions : defines
  users ||--o{ refresh_tokens : owns
  users ||--o{ security_audit_events : performs

  roles {
    uuid id PK
    text code UK
    text name
  }

  permissions {
    uuid id PK
    text key UK
    text resource
    text action
  }

  role_permissions {
    uuid role_id FK
    uuid permission_id FK
    text effect
  }

  users {
    uuid id PK
    text email UK
    text password_hash
    uuid role_id FK
    text status
    int version
    timestamptz created_at
    timestamptz updated_at
  }

  refresh_tokens {
    uuid id PK
    uuid user_id FK
    text token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
    uuid replaced_by_id
    timestamptz created_at
  }

  security_audit_events {
    uuid id PK
    uuid actor_user_id FK
    text action
    text target_type
    uuid target_id
    timestamptz created_at
  }
```

Constraints:

- `roles.code` is unique. The seed is `SUPER_ADMIN`, `ADMIN`, `CS`, and `DOC`.
- `permissions.key` is unique.
- `role_permissions` primary key is `(role_id, permission_id)`.
- `effect` is limited to `manage`, `view`, and `deny`.
- `users.email` has unique index `users_email_key`. CHECK constraint `users_email_normalized` requires `email = lower(email)`.
- `users.status` is limited to `active` and `inactive`.
- `users.role_id` references `roles`. One role per user is the approved decision in section 3.3.
- `users.version` starts at 1 and is checked on update.
- `refresh_tokens.token_hash` is unique.
- `refresh_tokens.replaced_by_id` references `refresh_tokens` and is null for the newest token.
- Timestamps are `timestamptz`, stored in UTC.

Indexes:

- Unique index `users_email_key` on `users.email`.
- Index on `users.role_id`.
- Index on `refresh_tokens.user_id`.
- Partial index on `refresh_tokens.user_id` where `revoked_at` is null, for logout-all and deactivation.
- Index on `security_audit_events.target_id`.

Migration strategy, carried out by Phase 1B.1:

1. Add a new Prisma migration. Do not edit `20261201120000_init`.
2. Create the tables and constraints above.
3. Seed the four roles, the permission keys in section 3.1, and the direct `role_permissions` rows in the same migration transaction.
4. Do not seed a row for a **ยังไม่ระบุ** cell.
5. Generate the Prisma client through the existing `prisma generate` path.

That migration is `20261201160000_phase_1b1_permission_foundation` in commit `371de9d481d80be643692ea683bf5aad8626df57`. Phase 1C adds no migration. This design document does not itself change the schema.

### 3.6 API contracts

All routes use the existing prefix `/api/v1`. Operation ids are stable for the OpenAPI client. Request and response passwords and tokens stay under the Pino redact list.

Authentication responses do not include the password hash. Error bodies for bad credentials are `401` with a single message, `Invalid email or password`, for both unknown email and wrong password. Inactive users receive that same message. A malformed or expired access token on a protected route is `401`. A confirmed `deny`, or a missing grant on a shipped endpoint, is `403`.

`POST /api/v1/auth/login`

```json
{ "email": "user@example.com", "password": "secret" }
```

```json
{
  "accessToken": "<jwt>",
  "refreshToken": "<opaque>",
  "expiresIn": 0,
  "user": {
    "id": "<uuid>",
    "email": "user@example.com",
    "role": "ADMIN",
    "status": "active"
  }
}
```

`expiresIn` is the access-token lifetime in seconds. The number is an unresolved parameter, so the contract shows `0` as a placeholder rather than a chosen lifetime.

`POST /api/v1/auth/refresh`

```json
{ "refreshToken": "<opaque>" }
```

The response shape matches login. The previous refresh token is revoked before the response is returned.

`POST /api/v1/auth/logout`

```json
{ "refreshToken": "<opaque>" }
```

Success is `204` with no body. An already revoked token still returns `204`, so logout does not reveal token state.

`GET /api/v1/users` requires a valid access token and effective `users.manage`. The list uses server-side pagination. The approved default is page 1, 20 items, sorted by `email ASC` and then `id ASC`. A maximum page size remains unresolved. Each item has `id`, `email`, `role`, `status`, `version`, `createdAt`, and `updatedAt`. The response omits the password hash.

`POST /api/v1/users` requires a valid access token and effective `users.manage`.

```json
{
  "email": "user@example.com",
  "password": "secret",
  "role": "CS"
}
```

The created user is `active`. Email is stored in normalized lowercase form. A duplicate email returns HTTP 409 `{ statusCode: 409, message: "Email already exists" }`. The response omits the password.

`PATCH /api/v1/users/:id` requires a valid access token, effective `users.manage`, and a matching `version`. A missing user returns HTTP 404 `{ statusCode: 404, message: "User not found" }`.

```json
{ "email": "new@example.com", "version": 1 }
```

A version mismatch is HTTP 409 `{ statusCode: 409, message: "Version conflict" }`. A duplicate email on update uses the same HTTP 409 email response.

`POST /api/v1/users/:id/deactivate` and `POST /api/v1/users/:id/activate` require a valid access token, effective `users.manage`, and a `version`. Each successful call locks the row, checks the version, increments it once, and writes one audit event in that transaction. Deactivation revokes that user's refresh tokens whose `revoked_at` is null.

`PUT /api/v1/users/:id/role` requires a valid access token and effective `users.manage`. It uses the same row lock, version check, single version increment, and audit event.

```json
{ "role": "DOC", "version": 2 }
```

`GET /api/v1/roles` requires a valid access token and effective `users.manage`, because role assignment needs the confirmed role catalog. The body is the four role codes and names, ordered by code ascending.

`GET /api/v1/permissions` is implemented in `de3d053668c2dce8ee9e563cfbca8f75bd7d055f`. The OpenAPI operationId is `listPermissions`. The route uses `AccessTokenGuard` and then `PermissionGuard`, and requires effective `security.manage`.

`PermissionGuard` reads `request.auth.permissions`. It does not query the database. The access-token path evaluated those values with the existing `effectivePermission` function, and the guard checks them with the existing `allows` function. A missing authentication context returns HTTP 401 `{ statusCode: 401, message: "Unauthorized" }`. Missing or empty permission metadata returns HTTP 403 `{ statusCode: 403, message: "Forbidden" }`. Method metadata overrides controller metadata. A missing permission, a missing effect, `deny`, or `view` when the route requires `manage` returns the same HTTP 403 body.

`PermissionsService.list` reads the permission registry, the roles, and the role-permission relations. It calculates each effect with `effectivePermission`. Returned effects are `manage`, `view`, or `deny`. A role with no row for a key omits that key. A missing cell is not returned as `missing`, `null`, or `deny`. A permission with no returned effect stays in the list with `effects: []`. The service does not hardcode the permission matrix. The response does not contain placeholder allow or deny values for missing cells.

This route does not add a Booking API, a Spare Space API, a Role-Permission Administration UI, or a role-permission mutation endpoint.

Phase 1 implements the refresh token in the JSON body. If a later production decision uses a cookie, the refresh field leaves the JSON and the cookie attributes are specified in that decision. Production cookie approval remains open. JSON transport for Phase 1 is implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`.

### 3.7 Security

| Topic | Design |
|-------|--------|
| Password storage | One-way Argon2id hash. Approved as TD-4 and R-8: 19 MiB, 2 iterations, parallelism 1. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. |
| Password in transit | HTTPS in deployed environments. Local HTTP is the existing development setup. |
| Access token | Signed JWT, verified by the API. Permission claims are not embedded. |
| Refresh token | Opaque, stored as a hash, revocable, replaced on each refresh. |
| Logout | Revokes the presented refresh token. |
| Logs | Passwords, access tokens, and refresh tokens stay redacted. Audit rows do not include them. |
| Inactive user | Login and refresh fail with the generic authentication error, and refresh tokens are revoked on deactivation. |
| Brute force | Approved and implemented in `e003a989a68b37105a0f598f27217ae2e3f9c91c`: 30 login requests per IP per rolling 15 minutes, then HTTP 429, and a per-email delay of 0, 1, 2, 4, and 8 seconds. Account lockout and a `locked` status stay rejected. Production rollout is not approved. |
| Session list | One user may hold more than one refresh token. The requirements do not define a session inventory screen. |
| Access-token revocation on logout | Rejected for Phase 1. Logout revokes the refresh token. The access token remains valid until its 15-minute expiry. |

### 3.8 Testing strategy

Use the existing Vitest and Supertest setup. Do not add Playwright for this phase until a login screen is in scope.

The tests below are implemented. Phase 1 is CLOSED — ACCEPTED WITH LIMITATIONS. Phase 1E commit `dcc11be5b373e04916c1b97e5ed302656274edd1` adds `authorizes the next request with the changed role on the same access token`. Local verification on 2 December 2026 passed the API suite with 20 files, 138 passed, 0 failed, and 0 skipped; the API client suite with 2 files and 4 passed; typecheck; lint; the API build; the web build; and two identical OpenAPI generations with no API client diff. Those counts are local results. GitHub Actions run `46827060342` succeeded for job `verify` on `main` at `1e9a1b0f362a7abccb4b9634f836c5ab43bcc368` and did not publish separate pass counts. Automated secret-leakage assertions do not cover every log and audit path, including a future logger that writes a request body. DOC has no separate assertion on user routes, and the approved criteria do not require one. Commit `31df0805dfb6d87f2acd5d27fe6e9fdcf51c2169` keeps its existing subject; its diff updates the generated API client. Production rollout is not approved, and the CI result does not certify production readiness.

Implemented tests:

- Login succeeds for an active user and rejects an inactive user, a wrong password, and an unknown email with the same status and message shape.
- Refresh rotates the token and rejects a revoked, expired, or reused token.
- Logout revokes the refresh token.
- Logs and audit rows for these paths contain neither the password nor the token.
- `users.manage` is `manage` for Admin and for Super Admin, and no `users.manage` row exists for CS or DOC.
- Super Admin effective `booking.update` is `manage`. DOC's `deny` remains only on DOC.
- `destination_history.export` is `deny` for Super Admin, Admin, CS, and DOC.
- `cutoff.create`, `cutoff.update`, and `cutoff.delete` are `manage` for all four roles, and no `cutoff.manage` key exists.
- A permission key that is absent from the seed cannot be found by the evaluator.
- User deactivation and role change commit the user row, the version, the refresh revocation, and the audit row together, or roll all of them back.
- A stale `version` returns `409`.

Authorization tests for Booking, Spare Space, Destination, Cut-off, and DOC Tasks assert the seed and the evaluator only. They do not add product endpoints.

### 3.9 Implementation sequence

Completed and remaining work:

1. Migration and seed for roles, permissions, and confirmed role entries. Implemented in `371de9d481d80be643692ea683bf5aad8626df57`.
2. Password hashing and the one-time Super Admin bootstrap. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`.
3. Login, refresh, and logout. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. Abuse Protection is implemented in `e003a989a68b37105a0f598f27217ae2e3f9c91c`. Its production rollout is not approved.
4. Access-token guard for routes that require an authenticated user. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`.
5. User management and role catalog, guarded by effective `users.manage`. Implemented in `1935551e6c4da1cc83d60e56d9a6923f1a1891d0`, `046272b4303af578f42ea218a4423ffee09678d6`, `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`, and `31df0805dfb6d87f2acd5d27fe6e9fdcf51c2169`.
6. Permission inspection, guarded by effective `security.manage`. Implemented in `de3d053668c2dce8ee9e563cfbca8f75bd7d055f` as `GET /api/v1/permissions`, operationId `listPermissions`. It uses `RequirePermission`, `PermissionGuard`, `PermissionsService`, and `PermissionsController`. It does not add a Booking API, a Spare Space API, a Role-Permission Administration UI, or a role-permission mutation endpoint.
7. OpenAPI export for the implemented routes, including `listPermissions`, is in the commits above and in `de3d053668c2dce8ee9e563cfbca8f75bd7d055f`.
8. Phase 1E acceptance is commit `dcc11be5b373e04916c1b97e5ed302656274edd1`. Phase 1 is CLOSED — ACCEPTED WITH LIMITATIONS. GitHub Actions run `46827060342` succeeded on `main` at `1e9a1b0f362a7abccb4b9634f836c5ab43bcc368`. Production rollout is not approved.

Feature modules stay out of this sequence. Their guards are added with those modules, using keys that already exist.

## 4. Decision status

Approved means the decision is accepted. Implemented means the named commit contains it. Production approval is separate and is not granted for Abuse Protection, Phase 1C, Phase 1D, or Phase 1E.

### 4.1 Approved and implemented

| Decision | Status |
|----------|--------|
| One role per user | Approved as TD-1 and AD-1. Implemented in `371de9d481d80be643692ea683bf5aad8626df57`. |
| Initial Super Admin bootstrap | Approved as TD-2 and AD-2. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. |
| Active and inactive user status | Approved as TD-3 and AD-3. The user-management lifecycle is implemented in `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`. |
| Argon2id password hash | Approved as TD-4 and R-8. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. |
| Access token 15 minutes and refresh token 12 hours from login | Approved as R-1. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. |
| Phase 1 refresh token in JSON, with no cookie | Approved as DD-3, R-2, and R-3. Implemented in `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`. |
| Logout leaves the access token valid until expiry | Approved. An access-token denylist is rejected. |
| Login abuse limits | Approved and implemented in `e003a989a68b37105a0f598f27217ae2e3f9c91c`. Production rollout is not approved. Account lockout is rejected. |
| User-list default of 20 items, `email ASC`, then `id ASC` | Approved and implemented in `1935551e6c4da1cc83d60e56d9a6923f1a1891d0`. |
| Duplicate email HTTP 409, missing user HTTP 404, version conflict HTTP 409 | Approved and implemented in `046272b4303af578f42ea218a4423ffee09678d6` and `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`. |
| Row lock, version check, one version increment, and one audit event per successful user mutation | Approved and implemented in `046272b4303af578f42ea218a4423ffee09678d6` and `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`. |
| Deactivation revokes that user's refresh tokens whose `revoked_at` is null | Approved and implemented in `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`. |
| Permission inspection through `GET /api/v1/permissions` | Requires effective `security.manage`. Implemented in `de3d053668c2dce8ee9e563cfbca8f75bd7d055f`. Production rollout is not approved. |

### 4.2 Unresolved

These remain open. This reconciliation does not choose a value for them.

| Decision | Why it is open |
|----------|----------------|
| Production cookie attributes | Requirements section 5.1 defer storage and cookie policy until the production domain architecture exists. Phase 1 JSON transport does not close this confirmation. |
| Production CORS origin | Phase 1 keeps `credentials: false` and an explicit allowlist. No production origin is chosen. |
| Password length, complexity, expiry, self-service change, and administrator reset | Not specified. No complexity rule is created here. |
| User profile fields other than email, role, and status | Not specified. |
| Who besides Admin and Super Admin may manage users | CS and DOC are **ยังไม่ระบุ**. |
| Who may list permissions besides Super Admin | Only `security.manage` is confirmed. The route is implemented in `de3d053668c2dce8ee9e563cfbca8f75bd7d055f` and still requires that grant. No other role is approved here. |
| Maximum user-list page size | The default page size and sort are approved. A maximum is not specified. |
| Security-audit retention | Historical premise, superseded for Destination: Destination history retention was described as five years. Current Destination history retention is permanent, in the permission matrix and requirements §6.6. The retention period for security events is still not confirmed. |
| DOC Contact permission | Historical question: open question 13. Current Contact Master resolution: binding rule 6 in `docs/requirements/permission-matrix.md`. |
| Production domain, certificate, proxy, and VPN | Open questions 9 and 10. |
| Staging and production Redis host, port, ACL credentials, trusted proxy CIDRs, and HMAC secrets | Supplied by each environment. This repository does not name them. The authentication policy already records `REDIS_TLS=true` for production when Redis is configured, and a network-specific TLS value for staging. That record is not a production rollout approval. |
| Abuse Protection production rollout | The behavior is committed. Deployment beyond local development and CI has no approval. |
| Cancelling a Booking, other master edits, and DOC Task access for Admin and CS | Historical: these were outside the matrix. Current Freight Booking cancellation and Admin and CS DOC Task access are FB-04 and FB-06 in `docs/requirements/customer-uat-business-decisions-2026-12-06.md`. Actual Booking full cancellation is FD-S17, DECIDED / CLOSED on 8 December 2026. The Phase 1 seed was not changed. |

## 5. Risks

- Treating a missing permission row as a stored `deny` would close **ยังไม่ระบุ** cells. The evaluator must not write that row.
- Copying DOC's Booking `deny` onto Super Admin would contradict Super Admin's direct `manage` grant. Another role's `deny` is not copied in that case.
- Dropping Super Admin's explicit `deny` on `destination_history.export` would contradict the matrix. That denial is stored for all four roles.
- A generic `cutoff.manage` or `master_data.manage` key would grant actions the matrix does not name.
- Choosing a cookie for the refresh token before the production domain decision would also force a CORS change away from the Phase 0 setting.
- Putting the permission list inside the access token would keep a stale role until expiry. The design reads permissions from the database instead.
- Seeding a broad `master_data.manage` key would grant Shipper, Consignee, Carrier, Vessel, and Voyage edits that are not confirmed.
- Implementing Booking or Spare Space guards in Phase 1 would enforce product modules that are not part of this phase.

## 6. Files created or modified

| File | Action |
|------|--------|
| `docs/architecture/phase-1-technical-design.md` | Revised |

No application code, test, Prisma schema, migration, or Phase 0 document was modified.

## 7. Permission consistency audit

Each seed row is compared with `docs/requirements/permission-matrix.md`. A dash in the design is **ยังไม่ระบุ** and has no database row.

| Matrix row | Seed | Result |
|------------|------|--------|
| System Settings | `system_settings.manage`: Super Admin `manage`; other roles omitted | Matches. |
| Security | `security.manage`: Super Admin `manage`; other roles omitted | Matches. |
| Database | `database.manage`: Super Admin `manage`; other roles omitted | Matches. |
| Users | `users.manage`: Super Admin and Admin `manage`; CS and DOC omitted | Matches. Absence is not `deny`. |
| Master Data | No key | Not seeded. The row is a summary. CS "จัดการ CRM" is not expanded into Shipper, Consignee, Carrier, Vessel, or Voyage. |
| Customer ดูและแก้ไขทุกคน | `customer.manage`: Super Admin, Admin, and CS `manage`; DOC omitted | Matches. |
| Booking ดู | `booking.view`: Super Admin, Admin, and CS `manage`; DOC `view` | Matches **จัดการ** and **ดู**. |
| Booking แก้ไข | `booking.update`: Super Admin, Admin, and CS `manage`; DOC `deny` | Matches. DOC `deny` is not copied onto Super Admin. |
| Spare Space ดู | `spare_space.view`: Super Admin, Admin, and CS `manage`; DOC `view` | Matches. |
| Spare Space แก้ไข | `spare_space.update`: Super Admin, Admin, and CS `manage`; DOC `deny` | Matches. DOC `deny` is not copied onto Super Admin. |
| Destination เพิ่มและแก้ไข | `destination.create_update` `manage` for all four roles | Matches add and edit. Delete is not included. |
| Destination Import/Export | `destination.import_export`: Super Admin and Admin `manage`; CS and DOC `deny` | Matches. |
| ประวัติ Destination ดู | `destination_history.view` `view` for all four roles | Matches. |
| ประวัติ Destination Export | `destination_history.export` `deny` for Super Admin, Admin, CS, and DOC | Matches. Super Admin's explicit **ไม่มี** is preserved. |
| Cut-off เพิ่ม แก้ไข ลบ | `cutoff.create`, `cutoff.update`, and `cutoff.delete`, each `manage` for all four roles | Matches the three confirmed verbs. No generic `cutoff.manage`. CO-03, 6 December 2026, adds an inactive-Voyage business rule and does not change these seed effects. |
| DOC Tasks | `doc_task.manage`: Super Admin and DOC `manage`; Admin and CS omitted | Matches the Phase 1 seed. The current matrix grants Admin and CS under FB-06. The seed was not changed with that decision. The omissions in this seed are not `deny`. |
| ตั้งค่า Notification และผู้รับ | `notification_settings.manage`: Super Admin and Admin `manage`; CS and DOC omitted | Matches. |

Checks required by this revision:

- No **ยังไม่ระบุ** cell is stored as `manage`, `view`, or `deny`.
- `master_data.manage` is not a key.
- Historical check from this revision: open question 13 had no Contact permission key. The current Contact Master permission is binding rule 6 in `docs/requirements/permission-matrix.md`.
- Phase 1 registers Booking and Spare Space keys and does not attach product guards or product endpoints for them.

## 8. Revision record

The 1 December 2026 revision corrects Super Admin inheritance, stores `destination_history.export` as `deny` for all four roles, and splits Cut-off into create, update, and delete.

The 2 December 2026 reconciliation records Phase 1B commits `371de9d481d80be643692ea683bf5aad8626df57`, `76e742267bc6750007c26f4c3b8ef7c9c599fbe8`, and `e003a989a68b37105a0f598f27217ae2e3f9c91c`, and Phase 1C commits `1935551e6c4da1cc83d60e56d9a6923f1a1891d0`, `046272b4303af578f42ea218a4423ffee09678d6`, `4a19bbfe8d3c6a588840511c27a46c74b1ab88ca`, and `31df0805dfb6d87f2acd5d27fe6e9fdcf51c2169`. Single-role assignment, Super Admin bootstrap, active and inactive status, Argon2id, and the user-management rules in section 4.1 are approved decisions. Section 4.2 stays unresolved. No production rollout is approved.

A later reconciliation on 2 December 2026 records Phase 1D commit `de3d053668c2dce8ee9e563cfbca8f75bd7d055f` and Phase 1E commit `dcc11be5b373e04916c1b97e5ed302656274edd1`. Phase 1D implements permission inspection. Phase 1E is accepted with limitations. The earlier documentation reconciliation is commit `335cb552d81d6af8a82605a7872777f35cc44c13`. Section 4.2 stays unresolved. No production rollout is approved.

The 2 December 2026 closure records Phase 1 as CLOSED — ACCEPTED WITH LIMITATIONS on `main` at `1e9a1b0f362a7abccb4b9634f836c5ab43bcc368`. GitHub Actions workflow CI run `46827060342`, job `verify`, completed with conclusion `success`. Section 4.2 stays unresolved. No production rollout is approved.
