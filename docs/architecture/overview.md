# Architecture overview

Next.js (`@act/web`) and NestJS (`@act/api`) run on the developer machine. PostgreSQL 18 runs in Docker Compose. The browser loads `/`, TanStack Query calls `getHealth`, and the API executes `SELECT 1` through Prisma.

The API writes the OpenAPI document. `packages/api-client` commits the generated client. The page formats the UTC timestamp with `formatBangkokDateTime` for Asia/Bangkok.

Master history database roles are implemented locally as described in `master-history-database-security.md`. Production deployment is still pending operational input.
