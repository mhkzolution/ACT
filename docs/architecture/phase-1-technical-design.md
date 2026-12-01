# ACT Phase 1A — Technical Design

**Status:** Design only, revised 1 December 2026. Waiting for approval before implementation.  
**Date:** 1 December 2026  
**Sources:** `docs/requirements/requirements-and-architecture.md`, `docs/requirements/permission-matrix.md`, and the Phase 0 code.  
**This document does not change application code, Prisma schema, or migrations.**

`permission-matrix.md` is the authoritative permission source from Phase 1 onward. This design does not add business rules. A cell marked **ยังไม่ระบุ** is not stored as allow or deny. Open question 13, DOC Contact management, stays open.

## 1. Existing architecture

Phase 0 is a pnpm workspace. `@act/web` (Next.js) calls `@act/api` (NestJS) through the generated `@act/api-client`. PostgreSQL 18 is defined in Docker Compose. Prisma 7.10.1 is connected with `@prisma/adapter-pg`.

The API is mounted at `/api` with URI version `1`, so the health check is `GET /api/v1/health`. OpenAPI is exported from the Nest application and the client is generated from that document. CORS allows only `WEB_ORIGIN` and sets `credentials: false`.

Pino redacts `authorization`, `cookie`, `password`, `token`, `refreshToken`, `accessToken`, and `secret`. Unhandled errors return `{ statusCode: 500, message: "Internal server error" }` and log only the error name. The database stores UTC. The web formats timestamps for `Asia/Bangkok`.

`apps/api/prisma/schema.prisma` has a generator and a PostgreSQL datasource. It has no models. Migration `20261201120000_init` creates no tables. There is no user, session, role, or permission code. Tests cover the health check, the Bangkok formatter, environment parsing, and the unhandled-error log. Playwright is not set up.

Production domain, VPN, CORS, and the authentication policy between domains are open questions 9 and 10. Refresh-token storage and cookie policy are explicitly deferred until that production architecture is confirmed.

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
- DOC can manage Destination and Cut-off.
- Destination import and export are confirmed for Admin and Super Admin only, and confirmed absent for CS and DOC.
- Destination history can be viewed by every role and exported by none.
- Only matrix marks **จัดการ**, **ดู**, and **ไม่มี** may become stored entries.

Business modules for Booking, Spare Space, Destination, Cut-off, and DOC Tasks are not built in Phase 1. Their confirmed permission keys are registered so later modules can attach a guard without a new permission model.

## 3. Proposed technical architecture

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

Direct stored entries for the current matrix. A dash means **ยังไม่ระบุ** and is not a row. Super Admin effective is the result after the rules above.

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

`destination.create_update` covers adding and editing a Destination. It does not grant deletion. The requirements forbid deleting a Destination for every role, so no `destination.delete` key is created.

Cut-off create, edit, and delete are three keys. The matrix confirms all three for every role. `cutoff.create` does not grant edit or delete. None of the three keys grants an action on Booking, Spare Space, Destination, or any other resource. There is no generic `cutoff.manage` key.

An effect named `manage` authorizes only the verb in that key. It does not authorize a different verb or a different resource.

The summary row "Master Data" is not a permission key. There is no `master_data.manage` entry. Shipper, Consignee, Carrier, Vessel, Voyage, and Contact are not seeded. DOC Contact stays open question 13. Customer management is stored because that matrix row is specific.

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

Where the browser stores the refresh token, and whether the cookie is `HttpOnly`, is not selected. The requirements defer that choice until the production domain architecture is confirmed. Phase 0 CORS also uses `credentials: false`, which cannot carry a credentialed cookie. See unresolved decisions.

### 3.3 User management

Confirmed requirements:

- Admin has `users.manage`. Super Admin's own matrix cell is also `manage`, so the effective result is `manage` without relying on a copied row.
- CS and DOC have no `users.manage` row. That absence is **ยังไม่ระบุ**, not `deny`.
- Login uses email and password, so a user record stores an email and a password hash.
- The actor who creates, edits, or assigns roles must hold effective `users.manage`.

Proposed technical decisions that still require approval:

- One role per user. The requirements name four roles and do not say whether a person can hold more than one. The proposed schema uses a single `users.role_id`. Multiple roles are not modeled unless this decision is approved.
- The first Super Admin is created by a one-time bootstrap command from environment values, only when no Super Admin exists. Those values are not logged. This bootstrap is not a confirmed business rule.
- User status is `active` or `inactive`, matching the Active/Inactive pattern used for masters. The matrix does not say that users cannot be deleted. Deactivation, and revoking refresh tokens during deactivation, stay proposed until approved.
- An initial password is accepted when an authorized actor creates a user. Administrator reset, self-service change, and password complexity are not proposed as policy. They remain unresolved.
- Role and status changes use a `version` column and one transaction that also writes a security audit row. The audit row records actor, action, target, and time. It does not record a password or a token. Audit retention is unresolved.

The API examples in section 3.6 show the proposed single-role and active-status shapes. They are not confirmed requirements.

### 3.4 Backend shape

New Nest modules, added only after this design is approved:

- `auth` for login, refresh, logout, and the access-token guard
- `users` for the confirmed user-management operations
- `permissions` for the registry, role catalog, and effective-permission inspection

`PrismaModule` stays the database access point. Guards call one `PermissionEvaluator`. Feature modules later depend on that evaluator and pass a permission key. They do not embed role-name comparisons.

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
- `users.email` is unique on the normalized lowercase value.
- `users.status` is limited to `active` and `inactive`.
- `users.role_id` references `roles`. A single role column is a proposed decision in section 3.3, not a confirmed requirement.
- `users.version` starts at 1 and is checked on update.
- `refresh_tokens.token_hash` is unique.
- `refresh_tokens.replaced_by_id` references `refresh_tokens` and is null for the newest token.
- Timestamps are `timestamptz`, stored in UTC.

Indexes:

- Unique index on `lower(users.email)`.
- Index on `users.role_id`.
- Index on `refresh_tokens.user_id`.
- Partial index on `refresh_tokens.user_id` where `revoked_at` is null, for logout-all and deactivation.
- Index on `security_audit_events.target_id`.

Migration strategy, after approval:

1. Add a new Prisma migration. Do not edit `20261201120000_init`.
2. Create the tables and constraints above.
3. Seed the four roles, the permission keys in section 3.1, and the direct `role_permissions` rows in the same migration transaction.
4. Do not seed a row for a **ยังไม่ระบุ** cell.
5. Generate the Prisma client through the existing `prisma generate` path.

No migration is created by this design.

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

`GET /api/v1/users` requires effective `users.manage`. The list uses server-side pagination. Page size is unresolved. Each item has `id`, `email`, `role`, `status`, `version`, `createdAt`, and `updatedAt`.

`POST /api/v1/users` requires effective `users.manage`.

```json
{
  "email": "user@example.com",
  "password": "secret",
  "role": "CS"
}
```

The created user is `active`. The response omits the password.

`PATCH /api/v1/users/:id` requires effective `users.manage` and a matching `version`.

```json
{ "email": "new@example.com", "version": 1 }
```

A version mismatch is `409`.

`POST /api/v1/users/:id/deactivate` and `POST /api/v1/users/:id/activate` require effective `users.manage` and a `version`. Deactivation revokes that user's refresh tokens in the same transaction.

`PUT /api/v1/users/:id/role` requires effective `users.manage`.

```json
{ "role": "DOC", "version": 2 }
```

`GET /api/v1/roles` requires effective `users.manage`, because role assignment needs the confirmed role catalog. The body is the four role codes and names.

`GET /api/v1/permissions` requires effective `security.manage`. It returns confirmed keys and, for each role, the effective effect after Super Admin inheritance. Roles with no row for a key omit that key. The response does not contain placeholder allow or deny values for missing cells.

These contracts assume the refresh token is returned in the JSON body. If the later production decision uses a cookie, the refresh field leaves the JSON and the cookie attributes are specified in that decision. Both shapes are not implemented now.

### 3.7 Security

| Topic | Design |
|-------|--------|
| Password storage | One-way hash. Proposed algorithm is Argon2id. The requirements do not name an algorithm. |
| Password in transit | HTTPS in deployed environments. Local HTTP is the existing development setup. |
| Access token | Signed JWT, verified by the API. Permission claims are not embedded. |
| Refresh token | Opaque, stored as a hash, revocable, replaced on each refresh. |
| Logout | Revokes the presented refresh token. |
| Logs | Passwords, access tokens, and refresh tokens stay redacted. Audit rows do not include them. |
| Inactive user | Login and refresh fail with the generic authentication error, and refresh tokens are revoked on deactivation. |
| Brute force | No threshold is confirmed. A counter is not added until the limit and lock duration are decided. |
| Session list | One user may hold more than one refresh token. The requirements do not define a session inventory screen. |
| Access-token revocation on logout | Not confirmed. Logout revokes the refresh token. The access token remains valid until it expires. |

### 3.8 Testing strategy

Use the existing Vitest and Supertest setup. Do not add Playwright for this phase until a login screen is in scope.

Tests that belong with the later implementation:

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

After this design is approved, and after the unresolved parameters that block a slice are decided:

1. Migration and seed for roles, permissions, and confirmed role entries.
2. Password hashing. The one-time Super Admin bootstrap runs only after that proposed decision is approved.
3. Login, refresh, and logout.
4. Access-token guard for routes that require an authenticated user.
5. User management and role catalog, guarded by effective `users.manage`.
6. Permission inspection, guarded by effective `security.manage`.
7. OpenAPI export and client generation through the existing commands.

Feature modules stay out of this sequence. Their guards are added with those modules, using keys that already exist.

## 4. Unresolved decisions

These are not decided by this design.

| Decision | Why it is open |
|----------|----------------|
| Refresh token in JSON body or cookie, and the cookie attributes | Requirements section 5.1 defers storage and cookie policy until the production domain architecture exists. |
| CORS `credentials` | Phase 0 sets `credentials: false`. A cookie-based refresh token conflicts with that setting. |
| Access-token lifetime and refresh-token lifetime | Not specified. |
| Whether logout must invalidate the access token immediately | The confirmed rule revokes the refresh token. |
| Password algorithm acceptance | Argon2id is proposed, not required by the specification. |
| Password length, complexity, expiry, self-service change, and administrator reset | Not specified. |
| Brute-force threshold, lock duration, and whether a lock is a user status | Not specified. A `locked` status is not part of this design. |
| One role per user | Proposed in section 3.3. The requirements do not say a person holds only one role. Approval is required before `users.role_id` is treated as final. |
| Initial Super Admin bootstrap | Proposed in section 3.3. Approval is required before a bootstrap command is part of implementation. |
| Active and inactive user status | Proposed so users follow the master Active/Inactive pattern. The matrix does not state this lifecycle. |
| User profile fields other than email | Not specified. Role and status are part of the proposals above. |
| Who besides Admin and Super Admin may manage users | CS and DOC are **ยังไม่ระบุ**. |
| Who may list permissions besides Super Admin | Only `security.manage` is confirmed. |
| Page size and sort fields for the user list | The table standard requires server-side pagination. The values are not specified. |
| Security-audit retention | Destination history retention is five years. That period is not confirmed for security events. |
| DOC Contact permission | Open question 13. |
| Production network, CORS, domain, and VPN | Open questions 9 and 10. |
| Cancelling a Booking, other master edits, and DOC Task access for Admin and CS | Listed as outside the matrix. |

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
| Cut-off เพิ่ม แก้ไข ลบ | `cutoff.create`, `cutoff.update`, and `cutoff.delete`, each `manage` for all four roles | Matches the three confirmed verbs. No generic `cutoff.manage`. |
| DOC Tasks | `doc_task.manage`: Super Admin and DOC `manage`; Admin and CS omitted | Matches. Those omissions are not `deny`. |
| ตั้งค่า Notification และผู้รับ | `notification_settings.manage`: Super Admin and Admin `manage`; CS and DOC omitted | Matches. |

Checks required by this revision:

- No **ยังไม่ระบุ** cell is stored as `manage`, `view`, or `deny`.
- `master_data.manage` is not a key.
- Open question 13 has no Contact permission key.
- Phase 1 registers Booking and Spare Space keys and does not attach product guards or product endpoints for them.

## 8. Revision record

This revision corrects Super Admin inheritance, stores `destination_history.export` as `deny` for all four roles, splits Cut-off into create, update, and delete, and marks single-role assignment and Super Admin bootstrap as decisions that still need approval.
