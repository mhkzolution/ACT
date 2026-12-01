# Phase 0 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the ACT pnpm monorepo so the Next.js app shows one health check backed by NestJS, Prisma, and PostgreSQL.

**Architecture:** Next.js and NestJS run on the host. PostgreSQL 18 runs in Docker Compose. The API owns the OpenAPI document, `packages/api-client` commits the generated client, and a hand-written `getHealth` treats HTTP 503 as data. `packages/shared` formats UTC timestamps for Asia/Bangkok.

**Tech Stack:** Node.js 26, pnpm 12.23.0, TypeScript 5.9.3, Next.js 16.4.6, NestJS 12.6.3, Prisma 7.10.1, PostgreSQL 18, Vitest 5.1.2, Tailwind CSS 4.3.5.

**Design:** `docs/superpowers/specs/2026-12-01-phase-0-foundation-design.md`

## Global Constraints

- Monorepo root is the current ACT directory. Leave `doc/` unchanged and do not commit it in these tasks.
- Package names are `@act/web`, `@act/api`, `@act/api-client`, `@act/shared`, and `@act/config`.
- PostgreSQL is the only Compose service. The named volume `act-postgres-data` mounts at `/var/lib/postgresql`.
- Local database name, user, and password are `act`.
- Prisma CLI, `@prisma/client`, and `@prisma/adapter-pg` are `7.10.1`. Do not install the Prisma 8 pre-release.
- The Prisma schema has no models. The initial migration creates no tables.
- Generated Prisma client under `apps/api/src/generated/` is gitignored.
- `GET /api/v1/health` returns HTTP 200 `{ "status": "ok", "database": "up", "timestamp": "<ISO UTC>" }` or HTTP 503 with exactly `{ "status": "error", "database": "down", "timestamp": "<ISO UTC>" }`.
- `getHealth` resolves for both HTTP 200 and HTTP 503 when the body is that health JSON. Any other failure rejects.
- `formatBangkokDateTime("2026-12-01T02:30:00.000Z")` returns `2026-12-01 09:30`. Invalid input throws `RangeError`.
- Web copy is `ACT`, `Database up`, `Database down`, `API unavailable`, and `Bangkok time`.
- One env template lives at the repository root. `.env`, `.env.test`, and `.env.local` stay untracked.
- API logs go through Pino. Redact `authorization`, `cookie`, `password`, `token`, `refreshToken`, `accessToken`, and `secret`.
- Development CORS origin is `WEB_ORIGIN` and `credentials` is `false`.
- No authentication, business tables, Playwright, Sentry, Zustand, React Hook Form, or TanStack Table.
- Do not invent business rules from the requirements open questions.

## File structure

| Path | Responsibility |
| --- | --- |
| `package.json`, `pnpm-workspace.yaml`, `.nvmrc` | Workspace root and engine pin |
| `packages/config` | Shared TypeScript, ESLint, and Prettier config |
| `packages/shared` | Bangkok timestamp formatter |
| `docker-compose.yml`, `.env.example` | Local PostgreSQL and env template |
| `apps/api` | NestJS API, Prisma, health route, OpenAPI export |
| `packages/api-client` | Committed OpenAPI document, generated client, `getHealth` |
| `apps/web` | Next.js health page |
| `.github/workflows/ci.yml` | Pull request and main quality gate |
| `README.md`, `docs/architecture/overview.md`, `docs/database/phase-0.md`, `docs/development/local-setup.md`, `docs/requirements/requirements-and-architecture.md` | Operator and requirements docs |

---

### Task 1: Workspace root and shared config

**Files:**
- Create: `package.json`
- Create: `pnpm-workspace.yaml`
- Create: `.nvmrc`
- Create: `.gitignore`
- Create: `packages/config/package.json`
- Create: `packages/config/typescript/base.json`
- Create: `packages/config/eslint/base.mjs`
- Create: `packages/config/prettier.json`

**Interfaces:**
- Consumes: none
- Produces: `@act/config` exports `./typescript`, `./eslint`, and `./prettier`. Root `packageManager` is `pnpm@12.23.0`.

- [ ] **Step 1: Confirm the workspace is not already installable**

Run: `pnpm install`

Expected: FAIL because `package.json` is missing.

- [ ] **Step 2: Write the root workspace files**

`package.json`

```json
{
  "name": "act",
  "private": true,
  "packageManager": "pnpm@12.23.0",
  "engines": {
    "node": ">=26"
  },
  "scripts": {
    "dev": "pnpm --parallel --filter @act/api --filter @act/web dev",
    "lint": "pnpm -r --if-present lint",
    "typecheck": "pnpm -r --if-present typecheck",
    "test": "pnpm -r --if-present test",
    "build": "pnpm -r --if-present build",
    "db:migrate": "pnpm --filter @act/api exec prisma migrate dev",
    "openapi:generate": "pnpm --filter @act/api openapi:export && pnpm --filter @act/api-client generate"
  }
}
```

`pnpm-workspace.yaml`

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

`.nvmrc`

```text
26
```

`.gitignore`

```gitignore
node_modules
dist
.next
coverage
.env
.env.test
.env.local
apps/api/src/generated
*.tsbuildinfo
```

- [ ] **Step 3: Write `@act/config`**

`packages/config/package.json`

```json
{
  "name": "@act/config",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "exports": {
    "./typescript": "./typescript/base.json",
    "./eslint": "./eslint/base.mjs",
    "./prettier": "./prettier.json"
  },
  "dependencies": {
    "@eslint/js": "10.0.1",
    "eslint": "10.16.0",
    "typescript": "5.9.3",
    "typescript-eslint": "8.74.0"
  }
}
```

`packages/config/typescript/base.json`

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "target": "ES2023"
  }
}
```

`packages/config/eslint/base.mjs`

```js
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.next/**",
      "**/coverage/**",
      "**/src/generated/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
);
```

`packages/config/prettier.json`

```json
{
  "singleQuote": false,
  "trailingComma": "all",
  "printWidth": 80
}
```

- [ ] **Step 4: Install and verify the config package resolves**

Run: `pnpm install`

Expected: PASS, with a `pnpm-lock.yaml` created.

Run: `pnpm --filter @act/config exec node -e "import('@act/config/eslint').then(() => console.log('config-ok'))"`

Expected: prints `config-ok`.

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-workspace.yaml pnpm-lock.yaml .nvmrc .gitignore packages/config
git commit -m "$(cat <<'EOF'
chore: add pnpm workspace and shared config

EOF
)"
```

If `git rev-parse --is-inside-work-tree` fails, run `git init` before `git add`. Add only the paths listed in each commit step.

---

### Task 2: Bangkok timestamp helper

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/eslint.config.mjs`
- Create: `packages/shared/vitest.config.ts`
- Create: `packages/shared/src/format-bangkok-date-time.ts`
- Create: `packages/shared/src/format-bangkok-date-time.test.ts`
- Create: `packages/shared/src/index.ts`

**Interfaces:**
- Consumes: `@act/config/typescript`
- Produces:

```ts
export const BANGKOK_TIME_ZONE = "Asia/Bangkok" as const;

export function formatBangkokDateTime(
  utcIso: string,
  pattern = "yyyy-MM-dd HH:mm",
): string;
```

- [ ] **Step 1: Write the failing test**

`packages/shared/package.json`

```json
{
  "name": "@act/shared",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "date-fns": "4.4.0",
    "date-fns-tz": "3.2.0"
  },
  "devDependencies": {
    "@act/config": "workspace:*",
    "eslint": "10.16.0",
    "typescript": "5.9.3",
    "vitest": "5.1.2"
  }
}
```

`packages/shared/tsconfig.json`

```json
{
  "extends": "@act/config/typescript",
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "noEmit": true,
    "lib": ["ES2023"],
    "types": ["vitest/globals"]
  },
  "include": ["src"]
}
```

`packages/shared/eslint.config.mjs`

```js
import base from "@act/config/eslint";

export default base;
```

`packages/shared/vitest.config.ts`

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
```

`packages/shared/src/format-bangkok-date-time.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { formatBangkokDateTime } from "./format-bangkok-date-time";

describe("formatBangkokDateTime", () => {
  it("formats a UTC instant in Asia/Bangkok", () => {
    expect(formatBangkokDateTime("2026-12-01T02:30:00.000Z")).toBe(
      "2026-12-01 09:30",
    );
  });

  it("throws RangeError for an unparseable instant", () => {
    expect(() => formatBangkokDateTime("not-a-date")).toThrow(RangeError);
  });
});
```

`packages/shared/src/index.ts`

```ts
export {
  BANGKOK_TIME_ZONE,
  formatBangkokDateTime,
} from "./format-bangkok-date-time";
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm install`

Run: `pnpm --filter @act/shared test`

Expected: FAIL because `./format-bangkok-date-time` does not exist.

- [ ] **Step 3: Write the implementation**

`packages/shared/src/format-bangkok-date-time.ts`

```ts
import { parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

export const BANGKOK_TIME_ZONE = "Asia/Bangkok" as const;

export function formatBangkokDateTime(
  utcIso: string,
  pattern = "yyyy-MM-dd HH:mm",
): string {
  const parsed = parseISO(utcIso);
  if (Number.isNaN(parsed.getTime())) {
    throw new RangeError(`Invalid UTC timestamp: ${utcIso}`);
  }
  return formatInTimeZone(parsed, BANGKOK_TIME_ZONE, pattern);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter @act/shared test`

Expected: PASS, 2 tests.

Run: `pnpm --filter @act/shared typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared pnpm-lock.yaml
git commit -m "$(cat <<'EOF'
feat: add Bangkok timestamp formatter

EOF
)"
```

---

### Task 3: PostgreSQL Compose and env template

**Files:**
- Create: `docker-compose.yml`
- Create: `.env.example`

**Interfaces:**
- Consumes: none
- Produces: Compose service `postgres` from image `postgres:18`, port `5432`, volume `act-postgres-data` at `/var/lib/postgresql`. Root env template keys `DATABASE_URL`, `API_PORT`, `WEB_ORIGIN`, `NEXT_PUBLIC_API_URL`.

- [ ] **Step 1: Confirm Compose config is absent**

Run: `docker compose config`

Expected: FAIL because `docker-compose.yml` is missing.

- [ ] **Step 2: Write Compose and the env template**

`docker-compose.yml`

```yaml
services:
  postgres:
    image: postgres:18
    ports:
      - "5432:5432"
    environment:
      POSTGRES_USER: act
      POSTGRES_PASSWORD: act
      POSTGRES_DB: act
    volumes:
      - act-postgres-data:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U act -d act"]
      interval: 5s
      timeout: 5s
      retries: 10

volumes:
  act-postgres-data:
```

`.env.example`

```text
DATABASE_URL=postgresql://act:act@localhost:5432/act?schema=public
API_PORT=3001
WEB_ORIGIN=http://localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:3001
```

- [ ] **Step 3: Verify the Compose file**

Run: `docker compose config`

Expected: PASS. The rendered service uses image `postgres:18` and the volume target `/var/lib/postgresql`.

- [ ] **Step 4: Commit**

```bash
git add docker-compose.yml .env.example
git commit -m "$(cat <<'EOF'
chore: add local PostgreSQL and env template

EOF
)"
```

---

### Task 4: Prisma schema and empty migration

**Files:**
- Create: `apps/api/package.json`
- Create: `apps/api/tsconfig.json`
- Create: `apps/api/eslint.config.mjs`
- Create: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/migration_lock.toml`
- Create: `apps/api/prisma/migrations/20261201120000_init/migration.sql`
- Create: `apps/api/prisma7.config.ts`

**Interfaces:**
- Consumes: root `.env` key `DATABASE_URL`
- Produces: Prisma Client generator output directory `apps/api/src/generated/prisma`. Migration `20261201120000_init` applies no tables.

- [ ] **Step 1: Write the API package and Prisma files**

`apps/api/package.json`

```json
{
  "name": "@act/api",
  "private": true,
  "version": "0.0.0",
  "scripts": {
    "dev": "nest start --watch",
    "start": "node dist/main.js",
    "build": "prisma generate && nest build",
    "lint": "eslint .",
    "typecheck": "prisma generate && tsc --noEmit",
    "test": "prisma generate && vitest run",
    "openapi:export": "tsx src/openapi.ts"
  },
  "dependencies": {
    "@nestjs/common": "12.6.3",
    "@nestjs/core": "12.6.3",
    "@nestjs/platform-express": "12.6.3",
    "@nestjs/swagger": "12.1.3",
    "@prisma/adapter-pg": "7.10.1",
    "@prisma/client": "7.10.1",
    "dotenv": "18.0.10",
    "nestjs-pino": "5.3.2",
    "pg": "8.23.1",
    "pino": "10.4.0",
    "pino-http": "11.0.0",
    "reflect-metadata": "0.2.2",
    "rxjs": "7.8.2",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@act/config": "workspace:*",
    "@nestjs/cli": "12.0.15",
    "@nestjs/testing": "12.6.3",
    "@types/express": "5.0.6",
    "@types/node": "26.6.11",
    "@types/pg": "8.23.1",
    "@types/supertest": "7.2.1",
    "eslint": "10.16.0",
    "prisma": "7.10.1",
    "supertest": "7.3.2",
    "tsx": "4.23.15",
    "typescript": "5.9.3",
    "vitest": "5.1.2"
  }
}
```

`apps/api/tsconfig.json`

```json
{
  "extends": "@act/config/typescript",
  "compilerOptions": {
    "module": "CommonJS",
    "moduleResolution": "Node",
    "outDir": "dist",
    "rootDir": "src",
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "declaration": false,
    "sourceMap": true,
    "types": ["node", "vitest/globals"]
  },
  "include": ["src"]
}
```

`apps/api/eslint.config.mjs`

```js
import base from "@act/config/eslint";

export default base;
```

`apps/api/prisma/schema.prisma`

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}
```

`apps/api/prisma/migrations/migration_lock.toml`

```toml
provider = "postgresql"
```

`apps/api/prisma/migrations/20261201120000_init/migration.sql`

```sql
-- phase 0: no business tables
```

`apps/api/prisma7.config.ts`

```ts
import { config } from "dotenv";
import { resolve } from "node:path";
import { defineConfig, env } from "prisma/config";

config({ path: resolve(process.cwd(), "../../.env") });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
```

Prisma commands for this package must run with the working directory `apps/api`, which `pnpm --filter @act/api exec` does.

- [ ] **Step 2: Create the local env file and start PostgreSQL**

Run:

```bash
test -f .env || cp .env.example .env
docker compose up -d
docker compose ps
```

Expected: the `postgres` service becomes healthy.

- [ ] **Step 3: Generate the client and apply the migration**

Run:

```bash
pnpm install
pnpm --filter @act/api exec prisma generate
pnpm --filter @act/api exec prisma migrate deploy
pnpm --filter @act/api exec prisma migrate status
```

Expected: generate succeeds, deploy applies `20261201120000_init`, and status reports the migration applied. No business tables are created.

Run:

```bash
docker compose exec postgres psql -U act -d act -c "\dt"
```

Expected: the command succeeds and reports no relations.

- [ ] **Step 4: Commit**

```bash
git add apps/api/package.json apps/api/tsconfig.json apps/api/eslint.config.mjs apps/api/prisma apps/api/prisma7.config.ts pnpm-lock.yaml
git commit -m "$(cat <<'EOF'
feat: add Prisma with an empty initial migration

EOF
)"
```

Do not add `.env` or `apps/api/src/generated`.

---

### Task 5: Health endpoint

**Files:**
- Create: `apps/api/nest-cli.json`
- Create: `apps/api/vitest.config.ts`
- Create: `apps/api/src/config/env.schema.ts`
- Create: `apps/api/src/config/env.schema.test.ts`
- Create: `apps/api/src/prisma/prisma.service.ts`
- Create: `apps/api/src/prisma/prisma.module.ts`
- Create: `apps/api/src/health/health.service.ts`
- Create: `apps/api/src/health/health-response.dto.ts`
- Create: `apps/api/src/health/health.controller.ts`
- Create: `apps/api/src/health/health.module.ts`
- Create: `apps/api/src/common/all-exceptions.filter.ts`
- Create: `apps/api/src/common/all-exceptions.filter.test.ts`
- Create: `apps/api/src/configure-app.ts`
- Create: `apps/api/src/app.module.ts`
- Create: `apps/api/src/main.ts`
- Create: `apps/api/test/health.e2e-spec.ts`

**Interfaces:**
- Consumes: `PrismaClient` from `../generated/prisma/client` inside `PrismaService`
- Produces:
  - `parseEnv(source: NodeJS.ProcessEnv): { DATABASE_URL: string; API_PORT: number; WEB_ORIGIN: string }`
  - `GET /api/v1/health` operation id `getHealth`
  - `configureApp(app)` sets the global prefix `api`, URI version `1`, CORS, and the exception filter

- [ ] **Step 1: Write the failing tests**

`apps/api/nest-cli.json`

```json
{
  "$schema": "https://json.schemastore.org/nest-cli",
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "deleteOutDir": true
  }
}
```

`apps/api/vitest.config.ts`

```ts
import { config } from "dotenv";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

config({ path: resolve(__dirname, "../../.env") });

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.e2e-spec.ts"],
    fileParallelism: false,
  },
});
```

`apps/api/src/config/env.schema.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.schema";

describe("parseEnv", () => {
  it("applies the default API port", () => {
    const parsed = parseEnv({
      DATABASE_URL: "postgresql://act:act@localhost:5432/act?schema=public",
      WEB_ORIGIN: "http://localhost:3000",
    });
    expect(parsed.API_PORT).toBe(3001);
  });

  it("rejects a missing database url", () => {
    expect(() =>
      parseEnv({
        WEB_ORIGIN: "http://localhost:3000",
      }),
    ).toThrow(/DATABASE_URL/);
  });
});
```

`apps/api/test/health.e2e-spec.ts`

```ts
import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { HealthController } from "../src/health/health.controller";
import { HealthService } from "../src/health/health.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { getLoggerToken } from "nestjs-pino";

describe("GET /api/v1/health", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("reports database up", async () => {
    const response = await request(app.getHttpServer()).get("/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: "ok",
      database: "up",
    });
    expect(response.body.timestamp).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
  });
});

describe("GET /api/v1/health when the database query fails", () => {
  it("returns the health object with HTTP 503", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        {
          provide: PrismaService,
          useValue: {
            $queryRaw: vi.fn().mockRejectedValue(new Error("db down")),
          },
        },
        {
          provide: getLoggerToken(HealthService.name),
          useValue: { error: vi.fn() },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    const response = await request(app.getHttpServer()).get("/api/v1/health");

    expect(response.status).toBe(503);
    expect(Object.keys(response.body).sort()).toEqual([
      "database",
      "status",
      "timestamp",
    ]);
    expect(response.body).toMatchObject({
      status: "error",
      database: "down",
    });
    expect(response.body.timestamp).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    await app.close();
  });
});
```

`apps/api/src/common/all-exceptions.filter.test.ts`

```ts
import { Controller, Get } from "@nestjs/common";
import { BadRequestException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { AllExceptionsFilter } from "./all-exceptions.filter";

@Controller("boom")
class BoomController {
  @Get("unknown")
  unknown(): void {
    throw new Error("postgresql://act:act@localhost/secret");
  }

  @Get("http")
  http(): void {
    throw new BadRequestException("Missing field");
  }
}

describe("AllExceptionsFilter", () => {
  it("hides unexpected error details", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BoomController],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter({ error: vi.fn() } as never));
    await app.init();

    const response = await request(app.getHttpServer()).get("/boom/unknown");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: "Internal server error",
    });
    await app.close();
  });

  it("keeps an HttpException body", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BoomController],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter({ error: vi.fn() } as never));
    await app.init();

    const response = await request(app.getHttpServer()).get("/boom/http");

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      message: "Missing field",
    });
    await app.close();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter @act/api test`

Expected: FAIL because the imported modules do not exist.

- [ ] **Step 3: Write the implementation**

`apps/api/src/config/env.schema.ts`

```ts
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url(),
  API_PORT: z.coerce.number().int().min(1).max(65535),
  WEB_ORIGIN: z.url(),
});

export type ApiEnv = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): ApiEnv {
  const parsed = envSchema.safeParse({
    DATABASE_URL: source.DATABASE_URL,
    API_PORT: source.API_PORT ?? "3001",
    WEB_ORIGIN: source.WEB_ORIGIN,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.path.join(".")).join(", "));
  }
  return parsed.data;
}
```

`apps/api/src/prisma/prisma.service.ts`

```ts
import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { parseEnv } from "../config/env.schema";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const env = parseEnv(process.env);
    const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
    super({ adapter });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
```

`apps/api/src/prisma/prisma.module.ts`

```ts
import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
```

`apps/api/src/health/health.service.ts`

```ts
import { Injectable } from "@nestjs/common";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { PrismaService } from "../prisma/prisma.service";

export type HealthBody = {
  status: "ok" | "error";
  database: "up" | "down";
  timestamp: string;
};

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(HealthService.name)
    private readonly logger: PinoLogger,
  ) {}

  async check(): Promise<HealthBody> {
    const timestamp = new Date().toISOString();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: "ok", database: "up", timestamp };
    } catch (error) {
      this.logger.error({ err: error }, "database health check failed");
      return { status: "error", database: "down", timestamp };
    }
  }
}
```

`apps/api/src/health/health.controller.ts`

```ts
import { Controller, Get, HttpStatus, Res } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { HealthResponseDto } from "./health-response.dto";
import { HealthService } from "./health.service";

@ApiTags("health")
@Controller({ path: "health", version: "1" })
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ operationId: "getHealth" })
  @ApiOkResponse({ type: HealthResponseDto })
  async getHealth(@Res({ passthrough: true }) response: Response) {
    const body = await this.health.check();
    response.status(
      body.status === "ok" ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE,
    );
    return body;
  }
}
```

`apps/api/src/health/health-response.dto.ts`

```ts
import { ApiProperty } from "@nestjs/swagger";

export class HealthResponseDto {
  @ApiProperty({ enum: ["ok", "error"] })
  status!: "ok" | "error";

  @ApiProperty({ enum: ["up", "down"] })
  database!: "up" | "down";

  @ApiProperty({ example: "2026-12-01T02:30:00.000Z" })
  timestamp!: string;
}
```

`apps/api/src/health/health.module.ts`

```ts
import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { HealthService } from "./health.service";

@Module({
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
```

`apps/api/src/common/all-exceptions.filter.ts`

```ts
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { Response } from "express";
import { PinoLogger } from "nestjs-pino";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      response
        .status(status)
        .json(typeof body === "string" ? { statusCode: status, message: body } : body);
      return;
    }
    this.logger.error({ err: exception }, "unhandled exception");
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: "Internal server error",
    });
  }
}
```

`apps/api/src/configure-app.ts`

```ts
import { INestApplication, VersioningType } from "@nestjs/common";
import { parseEnv } from "./config/env.schema";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { PinoLogger } from "nestjs-pino";

export function configureApp(app: INestApplication): void {
  const env = parseEnv(process.env);
  app.setGlobalPrefix("api");
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: "1",
  });
  app.enableCors({
    origin: env.WEB_ORIGIN,
    credentials: false,
  });
  const logger = app.get(PinoLogger, { strict: false });
  app.useGlobalFilters(
    new AllExceptionsFilter(
      logger ?? ({ error: () => undefined } as unknown as PinoLogger),
    ),
  );
}
```

`apps/api/src/app.module.ts`

```ts
import { Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import { HealthModule } from "./health/health.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        redact: {
          paths: [
            "req.headers.authorization",
            "req.headers.cookie",
            "*.password",
            "*.token",
            "*.refreshToken",
            "*.accessToken",
            "*.secret",
          ],
          censor: "[Redacted]",
        },
      },
    }),
    PrismaModule,
    HealthModule,
  ],
})
export class AppModule {}
```

`apps/api/src/main.ts`

```ts
import "reflect-metadata";
import { config } from "dotenv";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import pino from "pino";
import { AppModule } from "./app.module";
import { configureApp } from "./configure-app";
import { parseEnv } from "./config/env.schema";

config({ path: resolve(process.cwd(), "../../.env") });

async function bootstrap(): Promise<void> {
  let env: ReturnType<typeof parseEnv>;
  try {
    env = parseEnv(process.env);
  } catch {
    pino({ level: "fatal" }).fatal("invalid environment");
    process.exit(1);
  }
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app);
  await app.listen(env.API_PORT);
}

void bootstrap();
```

- [ ] **Step 4: Run the tests to verify they pass**

PostgreSQL from Task 4 must still be running, and `.env` must exist.

Run: `pnpm --filter @act/api test`

Expected: PASS for env parsing, both health cases, and both exception-filter cases.

- [ ] **Step 5: Commit**

```bash
git add apps/api
git commit -m "$(cat <<'EOF'
feat: add API health check

EOF
)"
```

Do not add `apps/api/src/generated` or `apps/api/dist`.

---

### Task 6: OpenAPI export and API client

**Files:**
- Create: `apps/api/src/openapi-config.ts`
- Create: `apps/api/src/openapi.ts`
- Modify: `apps/api/src/main.ts`
- Create: `packages/api-client/package.json`
- Create: `packages/api-client/tsconfig.json`
- Create: `packages/api-client/eslint.config.mjs`
- Create: `packages/api-client/openapi-ts.config.ts`
- Create: `packages/api-client/src/index.ts`
- Create: `packages/api-client/src/index.test.ts`
- Create: `packages/api-client/vitest.config.ts`
- Create: `packages/api-client/openapi.json` by running the export
- Create: `packages/api-client/src/generated/**` by running the generator

**Interfaces:**
- Consumes: `configureApp`, `AppModule`, operation id `getHealth`
- Produces:

```ts
export type HealthResponse = {
  status: "ok" | "error";
  database: "up" | "down";
  timestamp: string;
};

export function getHealth(options: { baseUrl: string }): Promise<HealthResponse>;
```

The web app imports `getHealth` from `@act/api-client`. The generated SDK stays in `packages/api-client/src/generated` and is committed. `getHealth` is hand-written so an HTTP 503 health body resolves.

- [ ] **Step 1: Write the failing client test**

`packages/api-client/package.json`

```json
{
  "name": "@act/api-client",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "generate": "openapi-ts"
  },
  "devDependencies": {
    "@act/config": "workspace:*",
    "@hey-api/openapi-ts": "0.99.0",
    "eslint": "10.16.0",
    "typescript": "5.9.3",
    "vitest": "5.1.2"
  }
}
```

`packages/api-client/tsconfig.json`

```json
{
  "extends": "@act/config/typescript",
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "noEmit": true,
    "lib": ["ES2023", "DOM"],
    "types": ["vitest/globals"]
  },
  "include": ["src"]
}
```

`packages/api-client/eslint.config.mjs`

```js
import base from "@act/config/eslint";

export default [
  ...base,
  {
    ignores: ["src/generated/**"],
  },
];
```

`packages/api-client/vitest.config.ts`

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
```

`packages/api-client/src/index.test.ts`

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { getHealth } from "./index";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getHealth", () => {
  it("returns a 200 health body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            status: "ok",
            database: "up",
            timestamp: "2026-12-01T02:30:00.000Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(getHealth({ baseUrl: "http://localhost:3001" })).resolves.toEqual({
      status: "ok",
      database: "up",
      timestamp: "2026-12-01T02:30:00.000Z",
    });
  });

  it("returns a 503 health body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            status: "error",
            database: "down",
            timestamp: "2026-12-01T02:30:00.000Z",
          }),
          { status: 503, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(getHealth({ baseUrl: "http://localhost:3001" })).resolves.toMatchObject({
      status: "error",
      database: "down",
    });
  });

  it("rejects a non-health error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("nope", { status: 500 })),
    );

    await expect(getHealth({ baseUrl: "http://localhost:3001" })).rejects.toThrow(
      /health/i,
    );
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm install && pnpm --filter @act/api-client test`

Expected: FAIL because `getHealth` is not exported.

- [ ] **Step 3: Write the client and the export script**

`packages/api-client/src/index.ts`

```ts
export type HealthResponse = {
  status: "ok" | "error";
  database: "up" | "down";
  timestamp: string;
};

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).length === 3 &&
    (record.status === "ok" || record.status === "error") &&
    (record.database === "up" || record.database === "down") &&
    typeof record.timestamp === "string"
  );
}

export async function getHealth(options: {
  baseUrl: string;
}): Promise<HealthResponse> {
  const response = await fetch(
    new URL("/api/v1/health", options.baseUrl),
  );
  const body: unknown = await response.json().catch(() => null);
  if ((response.status === 200 || response.status === 503) && isHealthResponse(body)) {
    return body;
  }
  throw new Error(`Health request failed with status ${response.status}`);
}
```

`packages/api-client/openapi-ts.config.ts`

```ts
import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "./openapi.json",
  output: "src/generated",
});
```

`apps/api/src/openapi-config.ts`

```ts
import { DocumentBuilder, OpenAPIObject } from "@nestjs/swagger";

export function buildOpenApiConfig(): Omit<OpenAPIObject, "paths"> {
  return new DocumentBuilder()
    .setTitle("ACT API")
    .setDescription("ACT internal API")
    .setVersion("1.0")
    .addServer("http://localhost:3001")
    .build();
}
```

`apps/api/src/openapi.ts`

```ts
import "reflect-metadata";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { configureApp } from "./configure-app";
import { buildOpenApiConfig } from "./openapi-config";

config({ path: resolve(process.cwd(), "../../.env") });

async function exportOpenApi(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  const document = SwaggerModule.createDocument(app, buildOpenApiConfig());
  const target = resolve(
    process.cwd(),
    "../../packages/api-client/openapi.json",
  );
  writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
}

void exportOpenApi();
```

Replace `apps/api/src/main.ts` with this file so `/api/docs` uses the same document config:

```ts
import "reflect-metadata";
import { config } from "dotenv";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { SwaggerModule } from "@nestjs/swagger";
import pino from "pino";
import { AppModule } from "./app.module";
import { configureApp } from "./configure-app";
import { parseEnv } from "./config/env.schema";
import { buildOpenApiConfig } from "./openapi-config";

config({ path: resolve(process.cwd(), "../../.env") });

async function bootstrap(): Promise<void> {
  let env: ReturnType<typeof parseEnv>;
  try {
    env = parseEnv(process.env);
  } catch {
    pino({ level: "fatal" }).fatal("invalid environment");
    process.exit(1);
  }
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app);
  const document = SwaggerModule.createDocument(app, buildOpenApiConfig());
  SwaggerModule.setup("api/docs", app, document);
  await app.listen(env.API_PORT);
}

void bootstrap();
```

- [ ] **Step 4: Generate, test, and check the operation id**

Run:

```bash
pnpm install
pnpm --filter @act/api-client test
pnpm openapi:generate
node --input-type=module -e "import doc from './packages/api-client/openapi.json' with { type: 'json' }; if (doc.paths['/api/v1/health'].get.operationId !== 'getHealth') process.exit(1);"
git diff --exit-code -- packages/api-client
```

Expected: client tests PASS, `operationId` is `getHealth`, and the second generate produces no diff.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/openapi.ts apps/api/src/openapi-config.ts apps/api/src/main.ts packages/api-client pnpm-lock.yaml
git commit -m "$(cat <<'EOF'
feat: generate the OpenAPI client for the health check

EOF
)"
```

---

### Task 7: Web health page

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/next.config.ts`
- Create: `apps/web/next-env.d.ts`
- Create: `apps/web/postcss.config.mjs`
- Create: `apps/web/eslint.config.mjs`
- Create: `apps/web/vitest.config.ts`
- Create: `apps/web/components.json`
- Create: `apps/web/src/app/globals.css`
- Create: `apps/web/src/app/layout.tsx`
- Create: `apps/web/src/app/page.tsx`
- Create: `apps/web/src/app/providers.tsx`
- Create: `apps/web/src/lib/utils.ts`
- Create: `apps/web/src/components/ui/card.tsx`
- Create: `apps/web/src/components/ui/badge.tsx`
- Create: `apps/web/src/features/health/health-status.tsx`
- Create: `apps/web/src/features/health/health-status.test.tsx`

**Interfaces:**
- Consumes: `getHealth({ baseUrl })` from `@act/api-client` and `formatBangkokDateTime` from `@act/shared`
- Produces: route `/` rendering `HealthStatus` inside a `QueryClientProvider`. Query key `["health"]`, `retry: 1`.

- [ ] **Step 1: Write the failing page test**

`apps/web/package.json`

```json
{
  "name": "@act/web",
  "private": true,
  "version": "0.0.0",
  "scripts": {
    "dev": "next dev --port 3000",
    "build": "next build",
    "start": "next start --port 3000",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@act/api-client": "workspace:*",
    "@act/shared": "workspace:*",
    "@tanstack/react-query": "5.108.4",
    "class-variance-authority": "0.7.1",
    "clsx": "2.1.1",
    "next": "16.4.6",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "tailwind-merge": "3.7.2"
  },
  "devDependencies": {
    "@act/config": "workspace:*",
    "@tailwindcss/postcss": "4.3.5",
    "@testing-library/react": "16.3.3",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "eslint": "10.16.0",
    "jsdom": "31.0.1",
    "tailwindcss": "4.3.5",
    "typescript": "5.9.3",
    "vitest": "5.1.2"
  }
}
```

`apps/web/src/features/health/health-status.test.tsx`

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HealthStatus } from "./health-status";

vi.mock("@act/api-client", () => ({
  getHealth: vi.fn(),
}));

import { getHealth } from "@act/api-client";

function renderStatus(): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <HealthStatus />
    </QueryClientProvider>,
  );
}

describe("HealthStatus", () => {
  beforeEach(() => {
    vi.mocked(getHealth).mockReset();
  });

  it("shows an up database in Bangkok time", async () => {
    vi.mocked(getHealth).mockResolvedValue({
      status: "ok",
      database: "up",
      timestamp: "2026-12-01T02:30:00.000Z",
    });
    renderStatus();
    expect(await screen.findByText("Database up")).toBeTruthy();
    expect(screen.getByText("2026-12-01 09:30")).toBeTruthy();
    expect(screen.getByText("Bangkok time")).toBeTruthy();
  });

  it("shows database down", async () => {
    vi.mocked(getHealth).mockResolvedValue({
      status: "error",
      database: "down",
      timestamp: "2026-12-01T02:30:00.000Z",
    });
    renderStatus();
    expect(await screen.findByText("Database down")).toBeTruthy();
  });

  it("shows API unavailable when the request fails", async () => {
    vi.mocked(getHealth).mockRejectedValue(new Error("network"));
    renderStatus();
    expect(await screen.findByText("API unavailable")).toBeTruthy();
  });

  it("leaves the time blank when the timestamp cannot be formatted", async () => {
    vi.mocked(getHealth).mockResolvedValue({
      status: "ok",
      database: "up",
      timestamp: "not-a-date",
    });
    renderStatus();
    expect(await screen.findByText("Database up")).toBeTruthy();
    expect(screen.queryByText("2026-12-01 09:30")).toBeNull();
  });
});
```

The component test overrides query retry to `false` so a rejected mock does not wait for the production retry. Production `HealthStatus` still sets `retry: 1`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm install && pnpm --filter @act/web test`

Expected: FAIL because `HealthStatus` does not exist.

- [ ] **Step 3: Write the web app**

`apps/web/tsconfig.json`

```json
{
  "extends": "@act/config/typescript",
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "preserve",
    "noEmit": true,
    "lib": ["DOM", "DOM.Iterable", "ES2023"],
    "allowJs": true,
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["next-env.d.ts", "src", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

`apps/web/next-env.d.ts`

```ts
/// <reference types="next" />
/// <reference types="next/image-types/global" />
```

`apps/web/next.config.ts`

```ts
import { config } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

config({
  path: resolve(dirname(fileURLToPath(import.meta.url)), "../../.env"),
});

const nextConfig: NextConfig = {
  transpilePackages: ["@act/shared", "@act/api-client"],
};

export default nextConfig;
```

`apps/web/postcss.config.mjs`

```js
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
```

`apps/web/eslint.config.mjs`

```js
import base from "@act/config/eslint";

export default base;
```

`apps/web/vitest.config.ts`

```ts
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.tsx"],
  },
});
```

`apps/web/components.json`

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": true,
  "tsx": true,
  "tailwind": {
    "css": "src/app/globals.css",
    "baseColor": "neutral",
    "cssVariables": true
  },
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui"
  }
}
```

`apps/web/src/app/globals.css`

```css
@import "tailwindcss";

:root {
  --background: 0 0% 100%;
  --foreground: 0 0% 3.9%;
  --card: 0 0% 100%;
  --card-foreground: 0 0% 3.9%;
  --border: 0 0% 89.8%;
  --primary: 0 0% 9%;
  --primary-foreground: 0 0% 98%;
  --destructive: 0 84% 60%;
  --destructive-foreground: 0 0% 98%;
  --radius: 0.5rem;
}

@theme inline {
  --color-background: hsl(var(--background));
  --color-foreground: hsl(var(--foreground));
  --color-card: hsl(var(--card));
  --color-card-foreground: hsl(var(--card-foreground));
  --color-border: hsl(var(--border));
  --color-primary: hsl(var(--primary));
  --color-primary-foreground: hsl(var(--primary-foreground));
  --color-destructive: hsl(var(--destructive));
  --color-destructive-foreground: hsl(var(--destructive-foreground));
  --radius-lg: var(--radius);
}

body {
  margin: 0;
  background: var(--color-background);
  color: var(--color-foreground);
}
```

`apps/web/src/lib/utils.ts`

```ts
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
```

`apps/web/src/components/ui/card.tsx`

```tsx
import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card text-card-foreground shadow-sm",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 p-6", className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.ComponentProps<"h1">) {
  return (
    <h1 className={cn("text-2xl font-semibold leading-none", className)} {...props} />
  );
}

export function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("p-6 pt-0", className)} {...props} />;
}
```

`apps/web/src/components/ui/badge.tsx`

```tsx
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        destructive: "border-transparent bg-destructive text-destructive-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
```

`apps/web/src/features/health/health-status.tsx`

```tsx
"use client";

import { getHealth } from "@act/api-client";
import { formatBangkokDateTime } from "@act/shared";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function HealthStatus() {
  const query = useQuery({
    queryKey: ["health"],
    retry: 1,
    queryFn: () =>
      getHealth({
        baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001",
      }),
  });

  if (query.isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>ACT</CardTitle>
        </CardHeader>
        <CardContent>
          <p>API unavailable</p>
        </CardContent>
      </Card>
    );
  }

  if (!query.data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>ACT</CardTitle>
        </CardHeader>
        <CardContent>
          <p>Checking database</p>
        </CardContent>
      </Card>
    );
  }

  let bangkokTime = "";
  try {
    bangkokTime = formatBangkokDateTime(query.data.timestamp);
  } catch {
    bangkokTime = "";
  }

  const down = query.data.database === "down";

  return (
    <Card>
      <CardHeader>
        <CardTitle>ACT</CardTitle>
      </CardHeader>
      <CardContent>
        <Badge variant={down ? "destructive" : "default"}>
          {down ? "Database down" : "Database up"}
        </Badge>
        {bangkokTime ? (
          <p>
            <span>Bangkok time</span> <span>{bangkokTime}</span>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
```

`apps/web/src/app/providers.tsx`

```tsx
"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
```

`apps/web/src/app/layout.tsx`

```tsx
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
```

`apps/web/src/app/page.tsx`

```tsx
import { HealthStatus } from "@/features/health/health-status";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <HealthStatus />
    </main>
  );
}
```

- [ ] **Step 4: Run the web tests and type check**

Run: `pnpm --filter @act/web test && pnpm --filter @act/web typecheck`

Expected: PASS. The success test finds `Database up` and `2026-12-01 09:30`.

- [ ] **Step 5: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "$(cat <<'EOF'
feat: show API health on the web home page

EOF
)"
```

---

### Task 8: CI and operator docs

**Files:**
- Create: `.github/workflows/ci.yml`
- Create: `README.md`
- Create: `docs/architecture/overview.md`
- Create: `docs/database/phase-0.md`
- Create: `docs/development/local-setup.md`
- Create: `docs/requirements/requirements-and-architecture.md`

**Interfaces:**
- Consumes: root scripts `lint`, `typecheck`, `test`, `build`, `openapi:generate`
- Produces: CI workflow that matches the design's twelve steps

- [ ] **Step 1: Write the workflow and docs**

`.github/workflows/ci.yml`

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  verify:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:18
        env:
          POSTGRES_USER: act
          POSTGRES_PASSWORD: act
          POSTGRES_DB: act
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U act -d act"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    env:
      DATABASE_URL: postgresql://act:act@localhost:5432/act?schema=public
      API_PORT: "3001"
      WEB_ORIGIN: http://localhost:3000
      NEXT_PUBLIC_API_URL: http://localhost:3001
    steps:
      - uses: actions/checkout@v5
      - uses: pnpm/action-setup@v4
        with:
          version: 12.23.0
      - uses: actions/setup-node@v5
        with:
          node-version: 26
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter @act/api exec prisma generate
      - run: pnpm --filter @act/api exec prisma migrate deploy
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm openapi:generate
      - run: git diff --exit-code -- packages/api-client
      - run: pnpm build
```

`README.md`

```md
# American Commercial Transport

Internal CRM and freight-operations foundation.

## Prerequisites

- Node.js 26
- pnpm 12.23.0
- Docker

## Local run

```bash
cp .env.example .env
docker compose up -d
pnpm install
pnpm db:migrate
pnpm dev
```

Web: http://localhost:3000

API health: http://localhost:3001/api/v1/health

API docs: http://localhost:3001/api/docs

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

GitHub Actions runs those checks plus Prisma migrate and an OpenAPI drift check.
```

`docs/architecture/overview.md`

```md
# Architecture overview

Next.js (`@act/web`) and NestJS (`@act/api`) run on the developer machine. PostgreSQL 18 runs in Docker Compose. The browser loads `/`, TanStack Query calls `getHealth`, and the API executes `SELECT 1` through Prisma.

The API writes the OpenAPI document. `packages/api-client` commits the generated client. The page formats the UTC timestamp with `formatBangkokDateTime` for Asia/Bangkok.
```

`docs/database/phase-0.md`

```md
# Phase 0 database

The Prisma schema has no business models. Migration `20261201120000_init` creates no tables. The health check uses `SELECT 1`. Later business tables arrive through committed Prisma migrations.
```

`docs/development/local-setup.md`

```md
# Local setup

1. Use Node.js 26.
2. Copy `.env.example` to `.env`.
3. Start PostgreSQL with `docker compose up -d`. The data volume mounts at `/var/lib/postgresql`.
4. Run `pnpm install`.
5. Run `pnpm db:migrate`.
6. Run `pnpm dev`.

`.env` is gitignored. The values in `.env.example` are localhost placeholders.
```

`docs/requirements/requirements-and-architecture.md`

Copy the requirements specification supplied in the planning session verbatim. It starts with `# American Commercial Transport (ACT)` and ends with `**End of Specification — Draft for Development Planning**`. Do not paraphrase rules, open questions, or phase boundaries. The stored document must contain these headings:

1. Project Overview
2. Technology Stack
3. Repository Architecture
4. System Architecture
5. Authentication & Authorization
6. Business Modules
7. Audit & Data Integrity
8. Development Standards
9. Testing Strategy
10. Git & CI/CD
11. Environment Management
12. Database Migration & Backup
13. Development Roadmap — Proposed
14. Open Questions — ห้าม AI เดา Business Rules
15. Development Principles

If that source text is not available, stop and ask for it. Do not reconstruct the business rules from memory.

- [ ] **Step 2: Run the local CI sequence**

Run:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm openapi:generate
git diff --exit-code -- packages/api-client
pnpm build
```

Expected: each command exits 0. PostgreSQL is running and `.env` exists.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml README.md docs/architecture/overview.md docs/database/phase-0.md docs/development/local-setup.md docs/requirements/requirements-and-architecture.md
git commit -m "$(cat <<'EOF'
ci: verify the foundation on pull requests

EOF
)"
```

---

## Self-review notes for the implementer

- Spec coverage is limited to Phase 0 acceptance criteria in the design. Business modules and the fourteen open questions have no tasks.
- `getHealth` in `@act/api-client` is the function the web imports. The generated files under `packages/api-client/src/generated` are the committed generator output.
- `configureApp` is the only place that sets the prefix, version, CORS, and exception filter, and both `main.ts` and the e2e tests call it.
- Root scripts use `pnpm -r --if-present` because `@act/config` has no lint, typecheck, test, or build script.
