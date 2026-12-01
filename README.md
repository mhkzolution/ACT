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
