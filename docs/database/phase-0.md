# Phase 0 database

**Phase 1 status:** CLOSED — ACCEPTED WITH LIMITATIONS. The database description below is unchanged. Phase 1B.1 remains the Phase 1 migration. Production rollout is not approved.

This document describes the Phase 0 baseline. Migration `20261201120000_init` creates no tables. The health check uses `SELECT 1`.

The current Prisma schema is not that baseline. Phase 1B.1 commit `371de9d481d80be643692ea683bf5aad8626df57` adds these models in migration `20261201160000_phase_1b1_permission_foundation`:

- `Role`
- `Permission`
- `RolePermission`
- `User`
- `RefreshToken`
- `SecurityAuditEvent`

Those models are present in the current schema. This document does not remove them and does not change the schema or either migration.
