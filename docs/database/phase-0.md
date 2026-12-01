# Phase 0 database

The Prisma schema has no business models. Migration `20261201120000_init` creates no tables. The health check uses `SELECT 1`. Later business tables arrive through committed Prisma migrations.
