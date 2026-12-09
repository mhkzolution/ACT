# Existing system audit

**Status:** Evidence from the repository. Not a change to Phase 1.
**Date:** 2 December 2026

## 1. Repository shape

The repository is a pnpm workspace (`pnpm@12.23.0`, Node.js `>=26`).

| Path | Package | Role today |
|------|---------|------------|
| `apps/web` | `@act/web` | Next.js App Router. One page, the health check |
| `apps/api` | `@act/api` | NestJS REST API |
| `packages/api-client` | `@act/api-client` | OpenAPI client generated from the API document |
| `packages/shared` | `@act/shared` | `formatBangkokDateTime` |
| `packages/config` | `@act/config` | Shared TypeScript and Prettier config |
| `docker-compose.yml` | — | PostgreSQL 18 and Redis |
| `docs/` | — | Requirements, Phase 0, and Phase 1 design |

`docs/architecture/overview.md` matches the running path: the browser loads `/`, TanStack Query calls the health operation, and the API runs `SELECT 1` through Prisma.

## 2. Technology that is installed

| Area | Installed | Specified in requirements §2 and §8, not installed in the app that would use it |
|------|-----------|-------------------------------------------------------------------------------------|
| Web | Next.js 16.4.6, React 19.3.1, Tailwind CSS 4.3.5, TanStack Query 5.108.4, `class-variance-authority`, `clsx`, `tailwind-merge` | TanStack Table, Zustand, React Hook Form, Zod on the web app, Playwright |
| Web UI | shadcn `new-york` config. Components present: `badge`, `card` | A full application shell, table, form, dialog, or navigation set |
| API | NestJS 12.6.3, Zod 4.6.7, Prisma 7.10.1, `@prisma/adapter-pg`, Pino, Swagger, Vitest 5.1.2, Supertest | Sentry |
| Shared | `date-fns` 4.4.0 and `date-fns-tz` 3.2.0, used by Bangkok formatting | — |
| Database | PostgreSQL. Migrations: `20261201120000_init` (no tables) and `20261201160000_phase_1b1_permission_foundation` | Business tables |

Playwright is named in the requirements testing strategy and is not part of the workspace scripts or dependencies. Phase 1's technical design records that Playwright is not set up.

## 3. Backend modules that exist

`apps/api/src/app.module.ts` imports:

- `PrismaModule`
- `HealthModule`
- `AbuseRedisModule`
- `AuthModule`
- `UsersModule`
- `PermissionsModule`

There is no booking module, spare-space module, carrier module, vessel module, voyage module, or destination module.

### HTTP surface

Global prefix `api`, URI version `1`. Confirmed operations in `packages/api-client/openapi.json`:

| Method and path | operationId | Authorization |
|-----------------|-------------|---------------|
| `GET /api/v1/health` | `getHealth` | Public |
| `POST /api/v1/auth/login` | `login` | Public, with Redis abuse controls |
| `POST /api/v1/auth/refresh` | `refreshSession` | Refresh token |
| `POST /api/v1/auth/logout` | `logout` | Refresh token |
| `GET /api/v1/auth/session` | `getSession` | Access token |
| `GET /api/v1/users` | `listUsers` | Access token and `users.manage` |
| `POST /api/v1/users` | `createUser` | Access token and `users.manage` |
| `PATCH /api/v1/users/{id}` | `updateUser` | Access token and `users.manage` |
| `POST /api/v1/users/{id}/activate` | `activateUser` | Access token and `users.manage` |
| `POST /api/v1/users/{id}/deactivate` | `deactivateUser` | Access token and `users.manage` |
| `PUT /api/v1/users/{id}/role` | `changeUserRole` | Access token and `users.manage` |
| `GET /api/v1/roles` | `listRoles` | Access token and `users.manage` |
| `GET /api/v1/permissions` | `listPermissions` | Access token and `security.manage` |

`apps/api/test/permissions.e2e-spec.ts` asserts that `GET /api/v1/bookings` and `GET /api/v1/spare-space` respond `404`. Those paths are absence checks. They are not approved resource names for a future module. Existing collections use a plural path (`/users`).

### API conventions worth reusing

- Controllers validate with Zod `safeParse`. Invalid input returns `400` with `{ statusCode: 400, message: "Invalid request" }`.
- User creation uses `@HttpCode(200)`, not `201`.
- List responses use `{ items, page, limit, total }`. User list defaults are page `1`, limit `20`, sort `email`, order `asc`.
- Conflict responses use `409`, including `{ statusCode: 409, message: "Version conflict" }` and unique-violation conflicts.
- Missing records use `404`. Authorization failures use `401` `{ statusCode: 401, message: "Unauthorized" }` and `403` `{ statusCode: 403, message: "Forbidden" }`.
- Unhandled errors return `500` `{ statusCode: 500, message: "Internal server error" }` and log the error name only.
- OpenAPI operation IDs are stable. The committed client is generated from the exported document.
- Timestamps in JSON are ISO strings. PostgreSQL stores `timestamptz(3)`. The web formats UTC for `Asia/Bangkok`.
- CORS allows `WEB_ORIGIN` and sets `credentials: false`.

### Write pattern worth reusing

User changes run in `prisma.$transaction`. The service locks the row with `SELECT ... FOR UPDATE`, compares `version`, increments `version`, and inserts one `security_audit_events` row in the same transaction. Unique violations become `409`.

That pattern is the closest concurrency and audit precedent. It does not store an old value, a new value, a quantity, or a reason.

## 4. Database that exists

Prisma models and mapped tables:

| Model | Table | Purpose |
|-------|-------|---------|
| `Role` | `roles` | `SUPER_ADMIN`, `ADMIN`, `CS`, `DOC` |
| `Permission` | `permissions` | Stable `resource.action` keys |
| `RolePermission` | `role_permissions` | Effect `manage`, `view`, or `deny` |
| `User` | `users` | Email, password hash, one role, `active` or `inactive`, `version` |
| `RefreshToken` | `refresh_tokens` | Hashed refresh tokens |
| `SecurityAuditEvent` | `security_audit_events` | Actor, action, target type, target id, timestamp |

Conventions visible in the migration:

- UUID primary keys.
- Snake-case table and column names.
- Foreign keys use `ON DELETE RESTRICT` and `ON UPDATE CASCADE`.
- Checks that Prisma cannot express are written in SQL. Examples: `users.email = lower(email)`, `users.version >= 1`.
- Partial indexes are written in SQL. Example: active refresh tokens.
- Seeded role and permission ids are fixed UUIDs inside the migration.

There are no tables for customers, contacts, shippers, consignees, carriers, vessels, voyages, destinations, cut-offs, bookings, spare space, allocations, or business history.

`security_audit_events` cannot represent a space ledger. It has no delta, no old/new payload, no reason, and no link to a second business row. Phase 1 uses it for `user.create`, `user.update`, `user.activate`, `user.deactivate`, and `user.role`. A later business ledger should be its own table. Reusing this table for quantities would change a Phase 1 security record.

## 5. Authentication and authorization

Confirmed and implemented:

- Email and password login. Password storage is Argon2id.
- JWT access token. The token carries the user id and token type `access`. It does not carry the permission list.
- Opaque refresh token. The database stores a hash. Refresh rotates the token. Logout revokes it.
- Each protected request loads permissions from the database.
- Failed login does not reveal whether the email exists.
- Login depends on Redis abuse state `READY`.
- The first Super Admin is a bootstrap command, not a public registration route.
- One role per user.
- The backend is the security boundary. Requirements principle 2 states that the frontend does not enforce permissions.

`effectivePermission` in `apps/api/src/permissions/effective-permission.ts`:

- A non-Super-Admin role uses only its own row. No row means `missing`.
- Super Admin keeps a direct row, including `deny`.
- Super Admin inherits `manage` or `view` from Admin, CS, or DOC only when Super Admin has no direct row.
- `allows(effect, "view")` accepts `view` and `manage`.
- `allows(effect, "manage")` accepts only `manage`.
- `deny` and `missing` allow neither.

`PermissionGuard` calls `allows(effect, "manage")` for the metadata key. `GET /api/v1/permissions` depends on that manage-only check through `RequirePermission("security.manage")`. A Spare Space read route cannot use this guard unchanged for DOC: DOC's `spare_space.view` effect is `view`, and `allows("view", "manage")` is false. `UsersManageGuard` is the same manage-only shape for `users.manage`.

The compatible proposal is a new view guard and a new update guard beside the existing guards, leaving `PermissionGuard` on its current manage-only contract. That proposal is in `05-technical-architecture.md` and `08-authorization-matrix.md`. It is not implemented.

### Spare Space keys already seeded

| Key | Super Admin | Admin | CS | DOC |
|-----|-------------|-------|----|-----|
| `spare_space.view` | `manage` | `manage` | `manage` | `view` |
| `spare_space.update` | `manage` | `manage` | `manage` | `deny` |

`manage` on `spare_space.view` satisfies a view check on that key. It does not grant `spare_space.update`. The Phase 1 design states that an effect named `manage` authorizes only the verb in that key.

The same split exists for `booking.view` and `booking.update`. No booking route uses those keys.

The permission matrix says Admin manages Booking and Spare Space the same way CS does, and that this comparison is not to be reopened. The seeded rows match that rule.

The matrix also says these items are not in the matrix and are neither grants nor denials:

- Who may view Booking, Spare Space, and Cut-off history.
- Permission to cancel a Booking, apart from DOC having no edit right.
- Which roles edit Carrier, Vessel, and Voyage.

This list is the finding of this audit. It is not the current matrix. Carrier, Vessel, and Voyage cells were added on 3 December 2026. FB-04, 6 December 2026, includes Freight Booking cancellation in Booking แก้ไข. FB-07 includes Booking history in Booking ดู. Spare Space history viewers remain outside the matrix. Cut-off history viewers are OD-CO-01, DECIDED / CLOSED on 8 December 2026, and the matrix prose was not edited. The current list is in `docs/requirements/permission-matrix.md`. The Actual Booking cancellation actor is FD-S17, DECIDED / CLOSED on the same date. The matrix sentence that Booking แก้ไข does not decide that actor was not edited.

`destination_history.view` is a Destination rule. It is not a Spare Space history rule.

## 6. Business modules specified and not built

From `docs/requirements/requirements-and-architecture.md`:

| Topic | Specified relationship or rule | Present in schema or API |
|-------|--------------------------------|--------------------------|
| Carrier | One carrier has many vessels. Field list is open question 6 | No |
| Vessel | One vessel belongs to one carrier | No |
| Voyage | One voyage belongs to one vessel. Voyage number is unique within a vessel. ETD may be added after creation. Example code `012W` | No |
| Destination | Code, name, country, optional UN/LOCODE port, active/inactive, no delete, field-level history kept 5 years | No |
| Spare Space | See `02-business-requirements.md` | Permission keys only |
| Booking | Tied to customer, contacts, shipper, consignee, and voyage. Draft, snapshot, cancel. Status machine not defined | Permission keys only |
| DOC tasks | SI, VGM, B/L. Created with a booking, including Draft | No |
| Cut-off | CY, SI/eSI, VGM per voyage. Separate create, update, and delete keys | Permission keys only |

## 7. Frontend baseline

`apps/web/src/app/page.tsx` renders `HealthStatus` inside a centered main column. The layout sets `lang="en"` and has no navigation.

`HealthStatus` is the only user-visible state pattern:

- Loading copy: "Checking database".
- Error copy: "API unavailable".
- Success uses `Card` and `Badge`.
- The timestamp uses `formatBangkokDateTime`.

`apps/web/src/features/auth/session-memory.ts` stores the access token and refresh token in module memory. Reloading the page clears that session. No page calls it. There is no login screen and no authenticated application shell.

Phase 2 screens therefore need a shell that does not exist yet. Building that shell is implementation work and is outside this review.

## 8. Tests that exist

- API unit tests for permissions, auth helpers, config, and the exception filter.
- API e2e tests for health, auth, login abuse, users, the permission foundation, and the permission HTTP surface.
- Web unit tests for the health view, public env, and session memory.
- Shared unit tests for Bangkok formatting.
- CI runs lint, typecheck, tests, Prisma migrate, OpenAPI drift, and production build.

No test covers space arithmetic, because no space module exists. The spare-space e2e test covers route absence only.

## 9. Compatibility conclusion

Phase 2 can reuse the workspace, API prefix, Zod validation, OpenAPI client pipeline, permission evaluator, role seed, optimistic version plus row lock, UTC storage, Bangkok display, and the Card/Badge visual baseline.

Phase 2 cannot reuse a carrier, voyage, destination, or booking entity. Those entities are not in the database. Creating a private copy of them inside a Spare Space module would duplicate the masters that requirements section 6.5 and 6.6 already define. The proposed design references those future tables and does not define a second carrier or voyage model. See `SS-21` and `06-database-design.md`.
