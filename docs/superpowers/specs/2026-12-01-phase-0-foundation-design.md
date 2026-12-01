# Phase 0 — Project Foundation Design

**Date:** 2026-12-01  
**Status:** Approved for implementation planning  
**Scope:** Monorepo foundation only

## Goal

Create a pnpm workspace in the current ACT repository that runs a Next.js app and a NestJS API on the developer machine, with PostgreSQL in Docker. The web app shows one health check. That check calls `GET /api/v1/health`, and the API proves database connectivity with `SELECT 1` through Prisma.

Authentication, roles, and every business module stay out of this phase.

## Decisions

- The monorepo root is the current ACT directory. The existing `doc/` directory stays unchanged.
- Layout follows the specification: `apps/web`, `apps/api`, `packages/api-client`, `packages/shared`, `packages/config`.
- Package names are `@act/web`, `@act/api`, `@act/api-client`, `@act/shared`, and `@act/config`.
- PostgreSQL is the only Compose service. Next.js and NestJS run on the host.
- The API owns the OpenAPI contract. The generated client is committed.
- `packages/shared` contains the confirmed timezone display helper and no business rules.
- Prisma stays on 7.10.1. The npm `latest` tag of the `prisma` package currently points at a Prisma 8 pre-release.
- Playwright, Sentry, Zustand, React Hook Form, and TanStack Table are added in the phase that first uses them.
- Production CORS, VPN, and backup ownership remain open questions from the specification and are not decided here.

## Repository layout

```text
ACT/
├── apps/
│   ├── web/
│   └── api/
├── packages/
│   ├── api-client/
│   ├── shared/
│   └── config/
├── docs/
│   ├── requirements/
│   ├── architecture/
│   ├── database/
│   ├── development/
│   └── superpowers/specs/
├── doc/                          # existing source material, unchanged
├── .github/workflows/ci.yml
├── docker-compose.yml
├── .env.example
├── .gitignore
├── .nvmrc
├── pnpm-workspace.yaml
├── package.json
└── README.md
```

`infrastructure/docker` is not created in this phase. The official PostgreSQL image needs no custom image or init script.

## Version pins

| Piece | Version |
| --- | --- |
| Node.js | 26 LTS, `engines.node` `>=26`, `.nvmrc` contains `26` |
| pnpm | 12.23.0, `packageManager` is `pnpm@12.23.0` |
| TypeScript | 5.9.3 |
| Next.js | 16.4.6 |
| React and React DOM | 19.3.1 |
| NestJS | 12.6.3 |
| Prisma CLI, `@prisma/client`, `@prisma/adapter-pg` | 7.10.1 |
| `pg` | 8.23.1 |
| PostgreSQL image | `postgres:18` |
| Tailwind CSS | 4.3.5 |
| Zod | 4.6.7 |
| TanStack Query | 5.108.4 |
| `@hey-api/openapi-ts` | 0.99.0 |
| Pino | 10.4.0 |
| `nestjs-pino` | 5.3.2 |
| Vitest | 5.1.2 |
| Supertest | 7.3.2 |
| ESLint | 10.16.0 |
| `typescript-eslint` | 8.74.0 |
| Prettier | 3.10.1 |
| Testing Library React | 16.3.3 |
| `date-fns` | 4.4.0 |
| `date-fns-tz` | 3.2.0 |

## Runtime

| Process | Where it runs | Port |
| --- | --- | --- |
| `@act/web` | Host | 3000 |
| `@act/api` | Host | 3001 |
| PostgreSQL | Docker Compose | 5432 |

Local database name, user, and password are `act`. These values are localhost and CI placeholders.

`docker-compose.yml` uses image `postgres:18`, publishes `5432`, and mounts the named volume `act-postgres-data` at `/var/lib/postgresql`. That is the volume path for the official PostgreSQL 18 image. The service health check is `pg_isready -U act -d act`.

Development flow:

1. `docker compose up -d`
2. `pnpm install`
3. `pnpm db:migrate`
4. `pnpm dev`

`pnpm dev` runs the API and web packages in parallel.

## Apps and packages

### `@act/api`

```text
apps/api/
├── prisma/schema.prisma
├── prisma/migrations/<timestamp>_init/migration.sql
├── prisma7.config.ts
├── src/main.ts
├── src/app.module.ts
├── src/config/env.schema.ts
├── src/prisma/prisma.module.ts
├── src/prisma/prisma.service.ts
├── src/health/health.controller.ts
├── src/health/health.service.ts
├── src/openapi.ts
└── test/health.e2e-spec.ts
```

Prisma schema:

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}
```

The connection URL lives in `prisma7.config.ts`, loaded from the repository-root `.env`. The schema has no models. The initial migration is committed and creates no tables. Generated client output under `apps/api/src/generated/` is gitignored. `prisma generate` runs before type check, test, and build.

`PrismaService` extends `PrismaClient`, receives `@prisma/adapter-pg` with `DATABASE_URL`, and disconnects on module destroy. It does not connect during construction. The first query opens the connection, so the OpenAPI export can boot without a running database.

Swagger UI is served at `/api/docs`. `src/openapi.ts` creates the Nest application, writes the OpenAPI document to `packages/api-client/openapi.json`, and closes the application without listening.

### `@act/web`

```text
apps/web/
├── src/app/layout.tsx
├── src/app/page.tsx
├── src/app/providers.tsx
└── src/features/health/health-status.tsx
```

The app uses the App Router, Tailwind CSS 4, and shadcn/ui `Card` and `Badge`. `providers.tsx` supplies a `QueryClient`. The page renders `HealthStatus`. `next.config.ts` loads the repository-root `.env` and transpiles `@act/shared` and `@act/api-client`.

Visible copy:

| State | Text |
| --- | --- |
| Page title | `ACT` |
| Database accepted the check | `Database up` |
| API returned database down | `Database down` |
| Request failed | `API unavailable` |
| Formatted time label | `Bangkok time` |

The health query key is `["health"]`. TanStack Query retries once.

`getHealth` returns the parsed health JSON for both HTTP 200 and HTTP 503. The page reads `database` from that JSON. A network failure, or a response that is not the health JSON, rejects the query and the page shows `API unavailable`.

### `@act/api-client`

`@hey-api/openapi-ts` reads `packages/api-client/openapi.json` and writes committed TypeScript into `packages/api-client/src/generated`. The health operation id is `getHealth`, and the package exports that function. Callers pass `baseUrl` from `NEXT_PUBLIC_API_URL`. The client treats HTTP 503 as a successful parse when the body contains `status`, `database`, and `timestamp`, and returns that body to the caller.

Root script `pnpm openapi:generate` exports the document from the API and regenerates the client.

### `@act/shared`

```ts
export const BANGKOK_TIME_ZONE = "Asia/Bangkok" as const;

export function formatBangkokDateTime(
  utcIso: string,
  pattern = "yyyy-MM-dd HH:mm",
): string;
```

The function parses the ISO string and formats it with `formatInTimeZone` in `Asia/Bangkok`. `2026-12-01T02:30:00.000Z` formats as `2026-12-01 09:30`. An unparseable string throws `RangeError`.

The API does not depend on this package in Phase 0. The web app does.

### `@act/config`

The package exports three entry points:

- `./typescript` — base `tsconfig` with `strict` and `noUncheckedIndexedAccess`
- `./eslint` — flat config base
- `./prettier` — Prettier config

Apps and packages extend these files. Each app sets its own module resolution. The base config does not enable `exactOptionalPropertyTypes`.

## Health contract

`GET /api/v1/health`

The controller path is `health` on URI version `1`, with global prefix `api`.

Success, HTTP 200:

```json
{
  "status": "ok",
  "database": "up",
  "timestamp": "2026-12-01T02:30:00.000Z"
}
```

Database failure, HTTP 503. The controller sets this status and returns the health object as the raw JSON body. The body is exactly these three fields:

```json
{
  "status": "error",
  "database": "down",
  "timestamp": "2026-12-01T02:30:00.000Z"
}
```

`timestamp` is UTC from `Date.toISOString()`. The web formats it for display. The API stores and returns UTC.

## Configuration and environment

One template, `.env.example`, lives at the repository root:

```text
DATABASE_URL=postgresql://act:act@localhost:5432/act?schema=public
API_PORT=3001
WEB_ORIGIN=http://localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:3001
```

`.env`, `.env.test`, and `.env.local` are gitignored. The API, Prisma, and Next.js all load the root `.env`.

API environment is validated with Zod before the server listens:

| Variable | Rule |
| --- | --- |
| `DATABASE_URL` | URL |
| `API_PORT` | integer from 1 to 65535, default `3001` |
| `WEB_ORIGIN` | URL |

An invalid environment stops the process with a fatal log before `listen`.

Development CORS allows the single origin in `WEB_ORIGIN`. `credentials` is `false` in this phase.

## Error handling and logging

- A failed `SELECT 1` is logged with Pino at error level. The log omits `DATABASE_URL` and the password.
- The 503 response body is the health object above.
- Any other unhandled error is logged and answered as `{ "statusCode": 500, "message": "Internal server error" }` with no stack trace in the body.
- An `HttpException` keeps its status code and response body.
- Pino redacts `authorization`, `cookie`, `password`, `token`, `refreshToken`, `accessToken`, and `secret`.
- The web keeps showing the status when the timestamp cannot be formatted, and leaves the time blank.

## Testing

Vitest runs every automated test in this phase.

| Test | Expectation |
| --- | --- |
| `formatBangkokDateTime("2026-12-01T02:30:00.000Z")` | returns `2026-12-01 09:30` |
| `formatBangkokDateTime("not-a-date")` | throws `RangeError` |
| `GET /api/v1/health` against PostgreSQL | HTTP 200, `status` `ok`, `database` `up`, `timestamp` matches an ISO UTC instant |
| `GET /api/v1/health` when `PrismaService.$queryRaw` rejects | HTTP 503 and a JSON body whose only fields are `status` `error`, `database` `down`, and an ISO UTC `timestamp` |
| Health page success, with the client mock returning `2026-12-01T02:30:00.000Z` | shows `Database up` and `2026-12-01 09:30` |
| Health page when the client returns `database` `down` | shows `Database down` |
| Health page when the client throws | shows `API unavailable` |

The 503 test replaces `PrismaService` in the Nest testing module. It does not require stopping Docker. The 200 test uses the CI or local `DATABASE_URL`. The web tests mock `@act/api-client`.

## CI

`.github/workflows/ci.yml` runs on pull requests and on pushes to `main`.

1. Check out the repository.
2. Set up pnpm 12.23.0 and Node.js 26.
3. `pnpm install --frozen-lockfile`.
4. Start a `postgres:18` service with database, user, and password `act`, and wait until it is healthy.
5. Export `DATABASE_URL`, `API_PORT`, `WEB_ORIGIN`, and `NEXT_PUBLIC_API_URL` from the local template, with the host `localhost`.
6. `pnpm --filter @act/api exec prisma generate`.
7. `pnpm --filter @act/api exec prisma migrate deploy`.
8. `pnpm lint`.
9. `pnpm typecheck`.
10. `pnpm test`.
11. `pnpm openapi:generate`, then `git diff --exit-code -- packages/api-client`. The export writes a deterministic document with no generation timestamp.
12. `pnpm build`.

The workflow password is the same localhost placeholder as `.env.example`.

## Root scripts

| Script | Behavior |
| --- | --- |
| `dev` | Run `@act/api` and `@act/web` in parallel |
| `lint` | `pnpm -r --if-present lint` |
| `typecheck` | `pnpm -r --if-present typecheck` |
| `test` | `pnpm -r --if-present test` |
| `build` | `pnpm -r --if-present build` |
| `db:migrate` | `prisma migrate dev` in `@act/api` |
| `openapi:generate` | Export OpenAPI and regenerate `@act/api-client` |

`@act/api`, `@act/web`, `@act/shared`, and `@act/api-client` define `lint` and `typecheck`. `@act/shared`, `@act/api`, and `@act/web` define `test`. `@act/api` and `@act/web` define `build`. `@act/shared` and `@act/api-client` export TypeScript source and have no build step. `@act/config` has no lint, typecheck, test, or build script.

## Documentation deliverables

Implementation adds these documents:

| File | Contents |
| --- | --- |
| `README.md` | Prerequisites, local run, test, and CI overview |
| `docs/requirements/requirements-and-architecture.md` | The supplied requirements specification, version 1.0, stored without changing its rules |
| `docs/architecture/overview.md` | Host apps, Docker PostgreSQL, and the health-check path |
| `docs/database/phase-0.md` | No business tables; connectivity check is `SELECT 1`; migrations are committed |
| `docs/development/local-setup.md` | Commands from this design |

## Out of scope

- Login, JWT, refresh tokens, users, and roles
- Customer, contact, shipper, consignee, carrier, vessel, voyage, destination
- Spare space, booking, DOC tasks, cut-off, and notifications
- Excel import and export
- Playwright
- Sentry
- Production domain, VPN, firewall, and backup ownership
- Any business rule listed as an open question in the requirements specification

## Acceptance criteria

- `docker compose up -d` starts PostgreSQL 18 and keeps data in the named volume mounted at `/var/lib/postgresql`.
- `pnpm dev` serves the web app on port 3000 and the API on port 3001.
- Opening `/` shows `Database up` and the health timestamp in Bangkok time.
- With the API still running and PostgreSQL stopped, reloading `/` shows `Database down`.
- With the API stopped, reloading `/` shows `API unavailable`.
- `GET /api/docs` shows the `getHealth` operation.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed locally.
- CI runs the same checks on a pull request, including the OpenAPI drift check.
- The repository contains no committed `.env` secrets and no business tables.
