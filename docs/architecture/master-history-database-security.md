# Master history database security

**Status:** The design is approved. Local database `act`, local `act_test`, and local `act_shadow` are implemented. Production deployment is **PENDING OPERATIONAL INPUT**. This document does not change the formal Permission Matrix.

**Date:** 3 December 2026. The design was reviewed the same day and then implemented. A backup of database `act` was taken and restored into a temporary database before ownership changed. History row counts were 0 before and after the transfer.

Labels used in the original design sections:

- **VERIFIED CURRENT STATE** — the catalog before this change. It is historical.
- **PROPOSED DESIGN** — the approved design. Local items are implemented where the implementation status says so.
- **KNOWN LIMITATIONS** — controls this design does not provide.

## Implementation status

| Control | Status |
|---|---|
| Roles `act_migrate`, `act_runtime`, and `act_test_owner` | IMPLEMENTED and VERIFIED on the local cluster. None is a superuser. None has `CREATEDB`. Runtime and Test Owner are not members of `act_migrate` |
| `act` remains the bootstrap superuser | IMPLEMENTED. It was not demoted |
| Application database `act`: database owner `act`, table owner `act_migrate` | IMPLEMENTED and VERIFIED |
| `act_test`: database and table owner `act_test_owner` | IMPLEMENTED and VERIFIED |
| `act_shadow`: database owner `act_migrate` | IMPLEMENTED. Used only by local `prisma migrate dev` |
| Runtime grants in the matrix below | IMPLEMENTED on `act` and `act_test` and VERIFIED from `information_schema` and `has_*_privilege` |
| `BEFORE TRUNCATE` statement triggers on all four history tables | IMPLEMENTED and VERIFIED |
| Existing row `UPDATE`/`DELETE` triggers | Kept. The table owner still receives the append-only error. Runtime receives SQLSTATE `42501` before that trigger |
| Environment separation | IMPLEMENTED. Nest reads `DATABASE_URL` only. Prisma Migrate reads `MIGRATE_DATABASE_URL`. Tests read `TEST_DATABASE_URL` for cleanup |
| Local workflow | IMPLEMENTED |
| CI workflow in `.github/workflows/ci.yml` | IMPLEMENTED in the repository. Not executed in this session |
| Production migration and credential rotation | PENDING OPERATIONAL INPUT. No production secret store is defined in this repository |
| Real PostgreSQL security test | VERIFIED locally by `apps/api/test/history-security.e2e-spec.ts` as `act_runtime` and `act_test_owner` on `act_test`. Historical suite from that role-split check: 29 files, 212 tests. Latest verification of the current working tree: API 44 test files, 311 tests passed; web 16 test files, 78 tests passed. The latest record is `docs/phase-2-spare-space/31-phase-2-final-implementation.md`. |

`act_fixture` was not created. `session_replication_role` was not granted. Trigger functions stay `SECURITY INVOKER`.

Prisma `create()` sends `INSERT ... RETURNING`. PostgreSQL requires `SELECT` for `RETURNING`, so audit writes use a plain `INSERT` and `security_audit_events` stays `INSERT` only. A `GRANT` issued by `act_runtime` does not raise `42501`. PostgreSQL returns warning `01007` and grants nothing. The security test checks that warning and checks that `UPDATE` on history remains false.

## Security objectives

**PROPOSED DESIGN.** The application runtime must be unable to change Master history after it is written. It must still insert a history row when a Master record changes, and the API must still be able to read that history.

**KNOWN LIMITATIONS.** This is not absolute immutability. A table owner can turn off its own triggers. A PostgreSQL superuser can bypass every database privilege and can disable every trigger. An infrastructure administrator who controls the cluster is outside this design.

## Threat model

In scope:

- The API process, its connection pool, and anyone using the runtime credential.
- `UPDATE`, `DELETE`, and `TRUNCATE` of history by that credential.
- Disabling or replacing a history trigger, altering a history table, and changing ownership or grants, when attempted with the runtime credential.
- A future migration that grants broad table privileges and accidentally includes history.
- A test cleanup path that disables history protection for other sessions.

Out of scope:

- A superuser, the table owner, or a host administrator.
- Stolen migration, fixture, or administrative credentials. Those credentials are trusted for the job they are given.
- Application permission bugs. Those are enforced by the API permission model.
- `security_audit_events` as an append-only audit log. The runtime grant below is limited to what the API writes. The same trigger policy is not proposed for that table.
- Booking snapshots and D4.

## VERIFIED CURRENT STATE

Catalog inspection on 3 December 2026 used the database selected by `DATABASE_URL`. The query ran in a read-only transaction and was rolled back. A later read-only check of `session_replication_role` on that same server was also rolled back. Neither check created a role, grant, or trigger.

| Item | Verified state |
|---|---|
| PostgreSQL | 18.7, Debian package `18.7-1.pgdg13+5` |
| Database | `act`, server port 5432 |
| `search_path` | `"$user", public` |
| Login roles other than system roles | `act` only |
| `act` | Login, superuser, `CREATEDB`, `CREATEROLE`, replication, `BYPASSRLS` |
| Ownership | `act` owns every application table, `destination_code_seq`, `_prisma_migrations`, and the four history functions |
| History functions | `SECURITY INVOKER`, no `search_path` setting |
| History triggers | `BEFORE DELETE OR UPDATE FOR EACH ROW` only. No `TRUNCATE` trigger |
| Default privileges | None (`pg_default_acl` empty) |
| Schema `public` | `pg_database_owner` has `USAGE` and `CREATE`. `PUBLIC` has `USAGE` only |
| `session_replication_role` | Context `superuser` on this server. Allowed values are `origin`, `replica`, and `local`. The boot value is `origin`. `pg_parameter_acl` contains no grants |

The four history tables are `destination_field_changes`, `carrier_field_changes`, `vessel_field_changes`, and `voyage_field_changes`.

As owner and superuser, `act` has `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `TRIGGER`, and `REFERENCES` on each history table. The row trigger rejects a normal `UPDATE` or `DELETE`. The same role can `TRUNCATE` the table or run `ALTER TABLE ... DISABLE TRIGGER`. Current end-to-end cleanup does that disable on the same Prisma client the API uses. `ALTER TABLE ... DISABLE TRIGGER` changes the catalog. It stays disabled for every session until a later `ENABLE TRIGGER`. A crash between those statements leaves history writable by every connection to that database.

Credentials, without secret values:

| Use | Verified behavior |
|---|---|
| Application runtime | `PrismaService` builds a `PrismaPg` pool from `parseEnv().DATABASE_URL` in the constructor. The pool is not rebuilt when the environment changes |
| API configuration | `parseEnv` reads `DATABASE_URL` only. It has no migration or fixture URL |
| Prisma Migrate | `apps/api/prisma7.config.ts` sets `datasource.url` from `DATABASE_URL`. No `shadowDatabaseUrl` |
| Local migration command | Root `db:migrate` runs `prisma migrate dev` |
| CI | `.github/workflows/ci.yml` runs `prisma migrate deploy`. It does not run `migrate dev`. The job `DATABASE_URL` uses the Compose bootstrap role `act` |
| Bootstrap | `docker-compose.yml` sets `POSTGRES_USER` to `act`. The PostgreSQL image creates that user as a superuser |
| Tests | Vitest loads the same `.env`. Test cleanup uses the application Prisma client |
| Production | No production host, secret store, or pooler is defined in this repository |
| Pooler | No PgBouncer configuration exists |

CI and Compose contain a database password for the ephemeral local database. That value is not a production secret and must not be copied into one.

### Verified API operations

These are the database operations in `apps/api/src`. Tests are not included. No API source calls `delete`, `deleteMany`, `TRUNCATE`, `ALTER`, or `setval`.

| Table or sequence | Operations the API performs |
|---|---|
| `users` | `SELECT`, `INSERT`, `UPDATE`, and `SELECT ... FOR UPDATE` |
| `refresh_tokens` | `SELECT`, `INSERT`, `UPDATE` |
| `security_audit_events` | `INSERT` only. No API read |
| `roles`, `permissions`, `role_permissions` | `SELECT` only |
| `destinations` | `SELECT`, `INSERT`, `UPDATE`, and `SELECT ... FOR UPDATE` |
| `destination_code_reservations` | `INSERT`, and `SELECT` in the destination-code capacity query |
| `monthly_pool_references` | `SELECT`, `INSERT` |
| `carriers`, `vessels`, `voyages` | `SELECT`, `INSERT`, `UPDATE`, and `SELECT ... FOR UPDATE` |
| Four `*_field_changes` tables | `SELECT`, `INSERT` |
| `destination_code_seq` | `nextval`, and `SELECT last_value, is_called` for the capacity warning |
| `_prisma_migrations` | No API access |

`SELECT ... FOR UPDATE` is used on `users`, `destinations`, `carriers`, `vessels`, and `voyages`. PostgreSQL 18 requires the table `UPDATE` privilege for `SELECT ... FOR UPDATE`, in addition to `SELECT`. Removing `UPDATE` from those tables would make those locks fail and the corresponding Master and account writes would stop.

PostgreSQL 18 sequence privileges, from the privilege documentation: `USAGE` allows `currval` and `nextval`; `UPDATE` allows `nextval` and `setval`; `SELECT` allows `currval`. The capacity query reads the sequence with `SELECT last_value, is_called FROM destination_code_seq`. The proposed grant therefore includes sequence `SELECT` as well as `USAGE`. Sequence `UPDATE` is not required by the API. It is required only by test `setval` calls. Withholding it does not change API code generation or the capacity warning. Tests that call `setval` must use the test-database owner on `act_test`, not the runtime connection.

End-to-end tests, on the shared client, also `DELETE` fixture rows, `DELETE` refresh tokens, security-audit rows, and some `role_permissions` rows, `SELECT` security-audit rows, and `setval`. Those are test operations. They are not a reason to grant the same privileges to the production runtime.

## PROPOSED DESIGN — role model

**APPROVED.** Four login roles. No `SECURITY DEFINER` function. Local attributes were read from `pg_roles` after creation.

| Role | Name | Attributes | Owns application tables | Where it exists |
|---|---|---|---|---|
| Administrative | existing `act` | Superuser, because the PostgreSQL image creates `POSTGRES_USER` as a superuser | No, after ownership transfer | Every environment, for emergency administration only |
| Schema owner / migration | `act_migrate` | `LOGIN`. Not superuser. No `CREATEDB`, `CREATEROLE`, replication, or `BYPASSRLS` | Tables it creates in the application database and in `act_shadow`. Not tables in `act_test` | Local, CI, and production |
| Application runtime | `act_runtime` | `LOGIN` only. No `CREATEDB`, `CREATEROLE`, superuser, replication, or `BYPASSRLS` | No | Local, CI, and production |
| Test-database owner | `act_test_owner` | `LOGIN` only. Not superuser. No `CREATEDB`, `CREATEROLE`, replication, `BYPASSRLS`, or `SET` on `session_replication_role`. Not a member of `act_migrate` | Tables it creates in `act_test` only | Local and CI clusters only. The role is not created in production |

`act_runtime` is not a member of `act_migrate` or `act_test_owner`, and it has no `SET` option on those roles. It cannot grant itself membership or become the owner. `act_test_owner` is not a member of `act_migrate` and is not created on a production cluster.

`SECURITY DEFINER` is used for one approved function, `public.delete_monthly_pool_if_eligible(uuid)`. History trigger functions stay `SECURITY INVOKER` and append-only. The delete function is owned by the migration role, sets `search_path` to `pg_catalog`, checks that `session_user` is `act_runtime`, and has `EXECUTE` granted only to that role. It does not grant `DELETE` on `monthly_pools`. History writes are ordinary `INSERT`s. In the application database the existing trigger functions stay `SECURITY INVOKER` and become owned by `act_migrate`. In `act_test` the same migration files create those functions under `act_test_owner`, so that role owns them there. Their default `PUBLIC` `EXECUTE` privilege is unchanged. An `INSERT` does not call these functions.

The administrative role remains a superuser. This design does not constrain it.

## PROPOSED DESIGN — migration privileges

**APPROVED.** Local `prisma migrate deploy` was executed. Local `prisma migrate dev` was not, so `act_shadow` has not been reset by Prisma.

Prisma ORM v7 distinguishes the commands:

- `prisma migrate dev` creates or resets a shadow database. Without `shadowDatabaseUrl`, the database user must have `CREATEDB` or be a superuser. With `shadowDatabaseUrl`, Prisma resets that existing database and does not create or drop it. The shadow URL must not be the application database.
- `prisma migrate deploy` and `prisma migrate resolve` do not use a shadow database. They do not require `CREATEDB`.
- `prisma migrate status` reads migration history. It does not use a shadow database.

`apps/api/prisma7.config.ts` reads `MIGRATE_DATABASE_URL` and attaches `shadowDatabaseUrl` only when the command is `migrate dev` and `SHADOW_DATABASE_URL` is set. CI and production run `migrate deploy` only. Production deployment commands are not defined in the repository. `CREATEDB` is not granted to `act_migrate`.

Separate workflows:

| Workflow | Command | Credential | Database | Shadow database | `CREATEDB` |
|---|---|---|---|---|---|
| Local migration authoring | `prisma migrate dev` | `MIGRATE_DATABASE_URL` as `act_migrate` | Application database `act` | Pre-created empty `act_shadow`, set as `shadowDatabaseUrl` | Not granted. The bootstrap superuser creates `act_shadow` once |
| Local and CI test schema | `prisma migrate deploy` | `TEST_DATABASE_URL` as `act_test_owner` | `act_test` | Not configured | Not granted. The bootstrap superuser creates the empty database |
| CI migration proof | `prisma migrate deploy` | `MIGRATE_DATABASE_URL` as `act_migrate` | `act_migrate_ci`, created empty by the CI bootstrap superuser and destroyed with the runner | Not configured | Not granted |
| Production | `prisma migrate deploy` | `MIGRATE_DATABASE_URL` as `act_migrate` | The production application database | Not configured | Not granted |

`act_migrate` still needs `USAGE` and `CREATE` on schema `public`, and ownership of the objects it alters. That is what `migrate deploy` needs in this project: the migrations create and alter tables, functions, and triggers, and they write `_prisma_migrations`. Ownership supplies those rights. Superuser does not.

If a developer runs `migrate dev` without `shadowDatabaseUrl`, Prisma reports that the user is not allowed to create a database. The remedy is the pre-created shadow database, not a `CREATEDB` grant on the production migration role.

## PROPOSED DESIGN — runtime grant matrix

**APPROVED.** These are database privileges, not the formal application Permission Matrix. Grants have no `GRANT OPTION`. The same matrix is applied on local `act` and `act_test`. `GRANT USAGE ON SCHEMA public TO act_runtime` from `act_migrate` is a no-op with warning `01007`, because `act_migrate` is not the schema owner. The bootstrap superuser grants that `USAGE` and revokes schema `CREATE`.

| Object | Runtime privileges | Why these operations |
|---|---|---|
| Application database and `act_test` | `CONNECT` | The API must open a session. `PUBLIC` already has `CONNECT` on a default PostgreSQL database. The same table grants below are applied in both databases. `act_runtime` receives no grant on `act_shadow` |
| Schema `public` | `USAGE` | The API must resolve existing objects. `CREATE` is withheld, so the runtime cannot create objects in this schema |
| `users` | `SELECT`, `INSERT`, `UPDATE` | Account reads and writes, including `SELECT ... FOR UPDATE` |
| `refresh_tokens` | `SELECT`, `INSERT`, `UPDATE` | Session lookup, issue, and rotation |
| `security_audit_events` | `INSERT` | The API inserts audit rows and does not read them. `SELECT` is withheld |
| `roles`, `permissions`, `role_permissions` | `SELECT` | Permission resolution and user creation. The API does not write these tables |
| `destinations` | `SELECT`, `INSERT`, `UPDATE` | Destination Master, including `SELECT ... FOR UPDATE` |
| `destination_code_reservations` | `SELECT`, `INSERT` | Reservation insert and the capacity count. The API does not update or delete reservations |
| `monthly_pool_references` | `SELECT`, `INSERT` | Pool reference reads and inserts. The API does not update or delete them |
| `carriers`, `vessels`, `voyages` | `SELECT`, `INSERT`, `UPDATE` | Master reads and writes, including `SELECT ... FOR UPDATE` |
| `destination_field_changes`, `carrier_field_changes`, `vessel_field_changes`, `voyage_field_changes` | `SELECT`, `INSERT` | History reads and appends |
| `destination_code_seq` | `USAGE`, `SELECT` | `nextval` and the capacity read of `last_value`. Sequence `UPDATE` is withheld, so the runtime cannot `setval` |
| `_prisma_migrations` | None | Migration bookkeeping stays with `act_migrate` |
| History trigger functions | No additional grant | Default `PUBLIC` `EXECUTE` remains. Runtime inserts do not call these functions |

Withheld on every application table: `DELETE`, `TRUNCATE`, `TRIGGER`, `REFERENCES`, `MAINTAIN`, and column-level grants. Withheld on the schema: `CREATE`. Withheld on history tables in particular: `UPDATE` and `DELETE`.

`DELETE` is not used by any current API operation. Withholding it does not change API behavior. Current end-to-end cleanup deletes rows through the application connection. That cleanup moves to database `act_test` and is described under fixture cleanup. It does not gain `DELETE` on the application database.

`UPDATE` stays on the tables the API updates or locks with `FOR UPDATE`. It is not granted on history, audit events, role tables, destination-code reservations, monthly-pool references, or the sequence.

No default privilege grants DML to `act_runtime`. A blanket default would include a future history table. Each migration grants the privileges for the objects it creates. A history migration grants `SELECT` and `INSERT`, then revokes `UPDATE`, `DELETE`, `TRUNCATE`, `TRIGGER`, and `REFERENCES` so the limit is visible in SQL.

### Runtime compatibility

No statement in `apps/api/src`, including raw SQL, `SELECT ... FOR UPDATE`, `nextval`, the sequence capacity read, history `findMany` and `createMany`, and the bootstrap advisory lock, requires a privilege withheld above. The bootstrap lock calls `pg_advisory_xact_lock` and `hashtext`, which are executable by `PUBLIC`. Foreign-key checks on insert are enforced by the table owner’s internal triggers, so the runtime does not need `REFERENCES`.

`security_audit_events` stays `INSERT` only. Prisma `create()` emits `INSERT ... RETURNING`, and `RETURNING` requires `SELECT`, so user-audit writes use a plain `INSERT` that supplies `gen_random_uuid()` and `CURRENT_TIMESTAMP`. The API does not read that table.

End-to-end cleanup, `setval`, permission-row setup, and audit reads use `act_test_owner` on `act_test`. They are listed in the fixture-cleanup section. No API operation requires `DELETE`, sequence `UPDATE`, audit `SELECT`, permission-table writes, `TRUNCATE`, `TRIGGER`, schema `CREATE`, or history `UPDATE`. Those privileges are not added. User, destination, carrier, vessel, and voyage API tests have run as `act_runtime` on `act_test`.

## PROPOSED DESIGN — history protection

**APPROVED.** The same policy applies to all four history tables. Local catalogs show the row trigger and the `BEFORE TRUNCATE` statement trigger on each table.

Keep the current `BEFORE DELETE OR UPDATE FOR EACH ROW` triggers. Add one statement trigger per table:

```sql
CREATE TRIGGER destination_field_changes_no_truncate
BEFORE TRUNCATE ON destination_field_changes
FOR EACH STATEMENT
EXECUTE FUNCTION destination_field_changes_reject_mutation();
```

Repeat that shape for `carrier_field_changes`, `vessel_field_changes`, and `voyage_field_changes`, each calling its existing reject function. PostgreSQL 18 supports `BEFORE TRUNCATE` statement triggers. A row trigger does not fire for `TRUNCATE`.

While a trigger is enabled, it fires for the table owner as well as for other roles. The owner does not get a silent bypass. The owner bypasses the protection by altering it: disabling the trigger, dropping it, or replacing its function. The owner can then `UPDATE`, `DELETE`, or `TRUNCATE`. A superuser can do all of that and can also set `session_replication_role`, which skips ordinary triggers for that session. A superuser also ignores grant checks. Neither the missing privileges nor the triggers stop a superuser or an administrator who can become one.

The runtime is not the owner and is not a superuser. PostgreSQL rejects the action before the trigger is the deciding control:

| Action | Runtime result |
|---|---|
| `UPDATE` or `DELETE` a history row | Insufficient privilege, SQLSTATE `42501`. `UPDATE` and `DELETE` are not granted |
| `TRUNCATE` | `42501`. `TRUNCATE` is not granted and the runtime is not the owner. The statement trigger is a second barrier if a later grant is too broad |
| `ALTER TABLE ... DISABLE TRIGGER`, `ENABLE TRIGGER`, or `DROP TRIGGER` | `42501`. Altering a table is an owner right, not the `TRIGGER` privilege. `TRIGGER` is not granted |
| Replace the trigger function | `42501`. The runtime does not own the function |
| `DROP` or `ALTER TABLE` | `42501`. The runtime does not own the table and has no `CREATE` on schema `public` |
| `ALTER TABLE ... OWNER TO` or `GRANT` / `REVOKE` | `42501`. The runtime is not the owner, has no grant option, and cannot `SET ROLE` to the owner |

Direct SQL with the runtime credential has the same limits as the API.

`act_migrate` is not granted `SET` on `session_replication_role`. That parameter is not part of normal migration. No application role receives that grant.

## Verified PostgreSQL behavior — `session_replication_role`

Read-only inspection of the running PostgreSQL 18.7 server, rolled back:

- `pg_settings.context` for `session_replication_role` is `superuser`.
- The allowed values are `origin`, `replica`, and `local`. The boot value is `origin`.
- `pg_parameter_acl` exists and has no rows. No role has been granted `SET` on this parameter.

PostgreSQL 18 documentation says a parameter with superuser context can be changed by a superuser or by a role that has been granted `SET` on that parameter. `GRANT SET ON PARAMETER` is a privilege on a cluster-wide parameter, not on one database or one table. This server does not have that grant. A non-superuser without it cannot execute `SET session_replication_role` or `SET LOCAL session_replication_role`.

The same documentation says that `replica` stops triggers and rules that still have their default configuration. Foreign keys are triggers, so foreign-key checks do not run in that session. `ENABLE REPLICA` and `ENABLE ALWAYS` triggers still fire. The four history triggers use the default configuration, so `replica` would skip them. `origin` and `local` do not skip them.

`SET LOCAL` lasts until the end of the current transaction and does not change other sessions. That isolation applies only after the role is already allowed to set the parameter. The privilege itself is not limited to `SET LOCAL`: a role that holds it can set the parameter for the whole session, including through client startup options. The database cannot force the change to stay inside one cleanup statement.

`ALTER TABLE ... DISABLE TRIGGER` is different. PostgreSQL treats altering a table as an owner right, not as the grantable `TRIGGER` privilege. A non-owner cannot disable a trigger. DDL in PostgreSQL is transactional. Disabling a named trigger, deleting rows, and enabling that same trigger in one transaction holds an exclusive lock until commit. Other sessions do not observe the disabled trigger, and a rollback restores it. Disabling one named trigger does not disable foreign-key triggers.

## PROPOSED DESIGN — fixture cleanup

**APPROVED.** `session_replication_role` is not used. `act_fixture` is not created. Superuser is not granted to `act_runtime`, `act_test_owner`, or any other test account. Cleanup is `apps/api/test/test-owner.ts`.

Three alternatives were compared:

| Alternative | What it requires | Result |
|---|---|---|
| A. Disposable database | A database that is created for tests and destroyed afterward | Selected as the CI boundary. The runner destroys its PostgreSQL service, including `act_test` |
| B. Named-trigger transaction | `act_test_owner`, which is not a superuser, disables only the four history triggers inside one transaction after proving the database name | Selected for setup and cleanup inside `act_test` |
| C. `session_replication_role` | Superuser, or `GRANT SET ON PARAMETER session_replication_role` | Rejected. On this server the parameter context is `superuser`, and no `SET` grant exists. Delegating it would skip ordinary triggers and foreign-key checks for the whole session |

The cleanup client opens `TEST_DATABASE_URL`. Its first statement is:

```sql
SELECT current_database() AS database_name, current_user AS role_name;
```

It continues only when `database_name` is `act_test` and `role_name` is `act_test_owner`. Otherwise it closes the connection and performs no `ALTER`, `DELETE`, or `setval`. It then uses one transaction, not autocommit:

```sql
BEGIN;
ALTER TABLE destination_field_changes DISABLE TRIGGER destination_field_changes_append_only;
ALTER TABLE carrier_field_changes DISABLE TRIGGER carrier_field_changes_append_only;
ALTER TABLE vessel_field_changes DISABLE TRIGGER vessel_field_changes_append_only;
ALTER TABLE voyage_field_changes DISABLE TRIGGER voyage_field_changes_append_only;
-- DELETE explicit fixture keys, children before parents
ALTER TABLE destination_field_changes ENABLE TRIGGER destination_field_changes_append_only;
ALTER TABLE carrier_field_changes ENABLE TRIGGER carrier_field_changes_append_only;
ALTER TABLE vessel_field_changes ENABLE TRIGGER vessel_field_changes_append_only;
ALTER TABLE voyage_field_changes ENABLE TRIGGER voyage_field_changes_append_only;
COMMIT;
```

`setval`, permission-row setup, and security-audit reads used by tests run on this same owner connection, and only after the same database-name check. Any error issues `ROLLBACK`. PostgreSQL rolls back the `DISABLE` with the transaction, so a failed cleanup does not leave those triggers disabled.

Foreign-key triggers are not named in the transaction, so they stay enabled. Deletes that violate a foreign key fail and roll back.

**Limitations of this cleanup.**

- The four names are a rule for the cleanup client. Ownership itself is wider: `act_test_owner` can disable any trigger on a table it owns in `act_test`, including a future `TRUNCATE` trigger, if a session does not follow this procedure.
- The client must not commit between `DISABLE` and `ENABLE`. A commit in that gap leaves the named triggers disabled for every session until another transaction enables them or the database is destroyed.
- The database-name check is in the client. A manual session that skips it can still run SQL as `act_test_owner`. It cannot disable triggers in database `act` or in production, because this role does not own those objects and is not created on a production cluster.
- The transaction takes an exclusive lock on each history table until commit. Other sessions on `act_test` wait. They do not see the triggers disabled when `ENABLE` happens before `COMMIT`.
- CI destruction of the PostgreSQL service is the last boundary. It removes `act_test` even if a cleanup transaction committed with a trigger left disabled. Local recovery is to drop and recreate `act_test`. Neither action is performed against `act` or production.
- This procedure does not use `TRUNCATE` and does not set `session_replication_role`.

Statements in the current tests that succeed only because the test client is a superuser, and that fail when that client is `act_runtime`:

- `ALTER TABLE ... DISABLE TRIGGER` and the following history deletes.
- `DELETE` of users, refresh tokens, security-audit rows, Master rows, reservations, monthly-pool rows, and role-permission rows.
- `setval` on `destination_code_seq`.
- `INSERT` and `UPDATE` of `permissions` and `role_permissions`.
- `SELECT` of `security_audit_events`.

Those statements move to the `act_test_owner` client. API requests stay on `act_runtime`. The runtime grant matrix is not widened for them.

## PROPOSED DESIGN — connection matrix

**VERIFIED CURRENT STATE.** One variable, `DATABASE_URL`, is doing every job. `parseEnv` reads that variable and no other database URL. `PrismaService` builds its pool from the parsed value when the process starts. `prisma7.config.ts` reads the same variable. Vitest loads the developer `.env`, so the Nest application inside an end-to-end test uses the developer database. CI sets the same variable for `prisma migrate deploy` and the test step. The local template names that database `act`. Changing the variable does not move pools that are already open.

**APPROVED.** `DATABASE_URL` is not reused for migration, test ownership, or the shadow database. The Nest process reads only `DATABASE_URL`. The value placed in that variable depends on which process is started. `apps/api/src/main.ts` exits if `MIGRATE_DATABASE_URL`, `TEST_DATABASE_URL`, or `SHADOW_DATABASE_URL` is set. The Vitest process keeps `TEST_DATABASE_URL` for the harness and does not pass it to `parseEnv` or `PrismaService`. Missing required URLs fail the process. There is no fallback to the administrative superuser.

| Connection | Variable | Who reads it | Role | Database | Who must not receive it |
|---|---|---|---|---|---|
| Runtime | `DATABASE_URL` | Nest `parseEnv` and `PrismaService` | `act_runtime` | Application database for the API process. `act_test` for the end-to-end Nest process | Prisma Migrate must not fall back to it |
| Migration | `MIGRATE_DATABASE_URL` | Prisma configuration for `migrate dev` and `migrate deploy` of the application schema | `act_migrate` | Local application database `act`, the production application database, or CI database `act_migrate_ci`. Never `act_test` | The Nest process, including end-to-end tests. `parseEnv` does not read it |
| Test owner | `TEST_DATABASE_URL` | The test harness client that migrates `act_test`, prepares fixtures, and cleans them up | `act_test_owner` | `act_test` only | The Nest constructor. It is not passed to `NestFactory` or `parseEnv`. Absent from production |
| Shadow | `SHADOW_DATABASE_URL` | Local Prisma configuration, as `shadowDatabaseUrl` | `act_migrate` | `act_shadow` only | CI, production, the Nest process, and the test owner client |

End-to-end startup:

1. The test runner sets `DATABASE_URL` to the `act_runtime` URL for `act_test` before creating the Nest application. The developer `.env` value, which points at `act`, is not left in place.
2. The runner does not pass `TEST_DATABASE_URL`, `MIGRATE_DATABASE_URL`, or `SHADOW_DATABASE_URL` into the Nest application.
3. Before the first API request, the runtime session runs `SELECT current_database(), current_user`. The suite stops unless the database is `act_test` and the user is `act_runtime`.
4. Setup and cleanup use a separate client constructed from `TEST_DATABASE_URL`. That client is not `PrismaService`.

`act_test_owner` can run `ALTER TABLE ... DISABLE TRIGGER` on the history tables in `act_test` only because it owns those tables. It gains that ownership by executing `CREATE TABLE` during `prisma migrate deploy` on `act_test`. Database ownership does not provide it. `act_migrate` is not connected to `act_test` and does not own those tables.

## Verified PostgreSQL behavior — ownership

A read-only catalog query on database `act`, rolled back, showed three different ownership fields:

| Object | Owner on this server |
|---|---|
| Database `act` | `act` |
| Schema `public` | `pg_database_owner` |
| The four `*_field_changes` tables | `act` |

`pg_database_owner` means the owner of the current database. It is not the owner recorded on each table. PostgreSQL stores table ownership on the table. The same role happens to own both the database and the tables today because that superuser created the tables.

PostgreSQL 18 does not treat altering a table as a grantable privilege. `ALTER TABLE ... DISABLE TRIGGER` requires the table owner or a superuser. Owning the database does not make a role the owner of tables created by another role. Membership in the table-owner role would also pass the ownership check, and this design does not grant that membership.

The role that executes `CREATE TABLE`, `CREATE FUNCTION`, and `CREATE SEQUENCE` becomes the owner of those objects. `prisma migrate deploy` therefore leaves the connecting role as the owner of every object the migration creates. A later `ALTER ... OWNER TO` is the other way to move that ownership.

The catalog above is the state before the transfer. After the transfer, every public table, sequence, function, and enum in database `act` is owned by `act_migrate`. The database owner remains `act`. In `act_test`, `act_test_owner` applied the migrations, so that role owns the public tables there. Those tables were not transferred to `act_migrate`.

If `act_migrate` owned the history tables in `act_test`, `act_test_owner` could not disable their triggers. Cleanup works because `act_test_owner` itself applies the migrations in `act_test`.

## PROPOSED DESIGN — ownership by database

**APPROVED.** Database ownership and table ownership are separate. Local catalogs match this table. CI `act_migrate_ci` was not created in this session.

| Database | Created by | Database owner | Schema `public` | Table, sequence, and function owner | Migrations applied by | API role | Fixture cleanup | Destroyed by |
|---|---|---|---|---|---|---|---|---|
| Local and production application database | Bootstrap superuser. Local name is `act` | Bootstrap superuser `act` locally. Production database owner is not defined in this repository | Owned through `pg_database_owner` by the database owner. `act_migrate` receives `USAGE` and `CREATE` | `act_migrate`, after the ownership transfer and every later migration | `act_migrate` through `MIGRATE_DATABASE_URL` | `act_runtime` | None | Not destroyed by tests |
| `act_test` | Bootstrap superuser, local or CI | `act_test_owner` | The database owner can create objects in `public`. `act_migrate` receives no privilege here | `act_test_owner`, because that role runs the migrations | `act_test_owner` through `TEST_DATABASE_URL` | `act_runtime`, end-to-end Nest process only | `act_test_owner` | CI: the runner destroys the service. Local: the bootstrap superuser may drop and recreate `act_test` only |
| `act_shadow` | Local bootstrap superuser, once | `act_migrate` | Database owner `act_migrate` | `act_migrate`, for objects Prisma creates while replaying migrations | Not a migration target. `prisma migrate dev` resets it through `SHADOW_DATABASE_URL` | None | None | Prisma resets its contents. Test cleanup does not drop it |
| CI `act_migrate_ci` | CI bootstrap superuser | Bootstrap superuser `act` | The superuser grants `act_migrate` `USAGE` and `CREATE`, and grants `act_runtime` `USAGE` | `act_migrate`, because that role runs `prisma migrate deploy` | `act_migrate` through `MIGRATE_DATABASE_URL` | None | None | The runner destroys the service |

`act_test_owner` is not created on the production cluster and receives no privilege on the production database. `act_runtime` is not a member of `act_migrate` or `act_test_owner`.

## PROPOSED DESIGN — local, CI, and production workflows

**APPROVED.** This is one sequence for each environment. `act_migrate` does not migrate `act_test`, and `act_test_owner` does not migrate the application database. The CI sequence is in `.github/workflows/ci.yml`. That workflow was not executed in this session. Production remains **PENDING OPERATIONAL INPUT**.

Local:

1. The Compose bootstrap superuser `act` already owns database `act`. It creates empty databases `act_test` with owner `act_test_owner`, and `act_shadow` with owner `act_migrate`. It also creates `act_runtime` and `act_migrate` without `CREATEDB`.
2. `act_migrate` applies migrations to `act` through `MIGRATE_DATABASE_URL`, using `SHADOW_DATABASE_URL` for `act_shadow` during `prisma migrate dev`. No shadow URL is used for `prisma migrate deploy`.
3. The developer API uses `DATABASE_URL` as `act_runtime` on `act`. It does not receive the other three URLs.
4. `act_test_owner` applies `prisma migrate deploy` to `act_test` through `TEST_DATABASE_URL`. It then owns the tables it created.
5. The end-to-end runner replaces `DATABASE_URL` with the `act_runtime` URL for `act_test` before starting Nest. It keeps `TEST_DATABASE_URL` for the owner client and does not pass that URL, `MIGRATE_DATABASE_URL`, or `SHADOW_DATABASE_URL` into Nest.
6. Cleanup runs as `act_test_owner` and stops unless `current_database()` is `act_test`. It does not connect to `act` or `act_shadow`.

CI, in this order, on the ephemeral PostgreSQL service:

1. The image creates the bootstrap superuser `act`. The job creates `act_migrate`, `act_runtime`, and `act_test_owner`. None is a superuser. `act_test_owner` is not a member of `act_migrate`. These roles exist only until the runner destroys the service. They are not production roles.
2. The bootstrap superuser creates `act_migrate_ci` owned by `act`, and `act_test` owned by `act_test_owner`. It does not create `act_shadow`. It grants schema `CREATE` to `act_migrate` on `act_migrate_ci`. Table ownership in `act_migrate_ci` follows the role that runs `prisma migrate deploy`.
3. The migrate step receives only `MIGRATE_DATABASE_URL`, pointed at `act_migrate_ci`. It runs `prisma migrate deploy`. It does not set a shadow URL. `act_migrate` has no `CREATEDB`. This step's environment is not exported to later steps.
4. A following setup step receives only `TEST_DATABASE_URL`, pointed at `act_test`. `act_test_owner` runs `prisma migrate deploy` and becomes the owner of the tables, sequences, and functions in that database. `act_migrate` is not granted privileges there.
5. The test step receives `DATABASE_URL` for `act_runtime` on `act_test`, and `TEST_DATABASE_URL` for cleanup. It does not receive `MIGRATE_DATABASE_URL` or `SHADOW_DATABASE_URL`. Nest reads only `DATABASE_URL`.
6. The runner destroys the service, including `act_migrate_ci` and `act_test`.

Production:

1. The production bootstrap superuser creates `act_migrate` without `CREATEDB`, and `act_runtime`. It does not create `act_test_owner`, `act_test`, `act_shadow`, or `act_migrate_ci`.
2. The migration job receives only `MIGRATE_DATABASE_URL` and runs `prisma migrate deploy`. No shadow database is configured.
3. After the runtime checks pass, API processes restart with `DATABASE_URL` set to `act_runtime`. They do not receive `MIGRATE_DATABASE_URL`.

Runtime credential rotation: add the new runtime password, restart every API process so `PrismaService` opens new pools, prove a Master write on a new process, and only then retire the old password. An environment change does not retarget an existing pool.

Rollback and recovery:

- If the protection migration fails, its transaction rolls back. The running API is still on the superuser URL and does not need a restart.
- Do not switch `DATABASE_URL` to `act_runtime` until a separate runtime session has passed the history checks.
- If the new API process cannot connect or cannot write, put the previous superuser URL back and restart again. Leave the new roles and triggers in place. Do not drop `act`.
- Do not revoke runtime grants, and do not retire the previous password, before the replacement process is healthy.

## PROPOSED DESIGN — deployment and recovery

**APPROVED as the production procedure. PENDING OPERATIONAL INPUT.** This repository does not name a production secret store. An operator must supply the backup, the secret-store steps, and the restart. Local ownership transfer followed the inspection and backup steps below. Production has not been changed.

Changing `DATABASE_URL` does not move connections that are already open. `PrismaService` passes the URL into `PrismaPg` when the process constructs the service. There is no pooler to retarget in place. A new credential is used only by processes started after the variable changes.

Complete all of the following before switching the API connection:

1. Read-only inspection: server version, the four history tables, their row triggers, their owner, and history row counts.
2. As `act`, create `act_migrate` without `CREATEDB`, and create `act_runtime`. Do not create `act_test_owner` or database `act_test` on production. Passwords come from the secret store or a generated CI value. They are not written into migration files.
3. Grant `USAGE, CREATE` on schema `public` to `act_migrate`, and `USAGE` to `act_runtime`.
4. Transfer ownership of the application tables, `destination_code_seq`, the history functions, and `_prisma_migrations` to `act_migrate`.
5. Apply the history-protection migration as `act_migrate`. It adds the four `TRUNCATE` triggers and the runtime grants and revokes. PostgreSQL runs that DDL in the migration transaction.
6. Open a new session as `act_runtime`, separate from the API pool. Prove the acceptance checks that can run before cutover, including a history `INSERT` and `SELECT` that the session rolls back.
7. Confirm the running API is still connected as the superuser and is healthy.

Only then switch the API:

8. Store the runtime URL in the application secret. Do not put the migration URL there.
9. Restart every API process. Old processes keep their existing pools until they exit. Those pools still work, because the superuser role is unchanged. New processes open pools as `act_runtime`.
10. Through a new process, check health and one real Master edit that writes history. Confirm that process is `act_runtime`.
11. After that check passes, remove the superuser URL from the application secret. Do not demote or drop `act`.

The migration job uses `MIGRATE_DATABASE_URL` from step 5 onward. It never uses the runtime URL.

Recovery if the new API process cannot connect, or can connect but cannot write:

- Put the previous superuser URL back into the application secret and restart the API again. An environment change without that restart leaves the failed pool in place.
- Leave the new roles, grants, and triggers in place. The superuser can still operate the application. History rows do not need to be restored.
- Do not revoke runtime grants before the replacement process is healthy.
- Do not retire the previous password before a restarted process has connected with the new one.

If the protection migration fails, its transaction rolls back. The API is still on the superuser URL and does not need a restart.

A later password rotation uses the same order: add the new password, restart so new pools connect, prove a Master write, then retire the old password.

## PROPOSED DESIGN — Prisma compatibility

**VERIFIED CURRENT STATE.**

- Runtime Prisma Client uses `DATABASE_URL`.
- Prisma Migrate uses `DATABASE_URL`.
- No shadow database URL is configured.
- Local authoring runs `migrate dev`. CI runs `migrate deploy`.
- The adapter is a node-postgres pool created at service construction.

**APPROVED and implemented.**

- The Nest process reads `DATABASE_URL` and no other database URL. For the application process that value is the `act_runtime` URL of the application database. For the end-to-end process the test runner replaces it with the `act_runtime` URL of `act_test` before Nest starts. The developer value pointing at `act` is not left in place. An API process that is already running keeps its previous pool until it is restarted.
- Prisma configuration reads `MIGRATE_DATABASE_URL` for application migrations and does not fall back to `DATABASE_URL`. Migrations of `act_test` use `TEST_DATABASE_URL` so `act_test_owner` owns that database.
- Local configuration sets `shadowDatabaseUrl` from `SHADOW_DATABASE_URL` to `act_shadow`. CI and production configuration omit that field. Prisma's `env()` helper fails when a variable is absent, so those configurations must omit the field rather than call `env()` on an empty value.
- Generated Prisma Client does not change. Privilege failures reach the API as PostgreSQL errors.
- The super-admin bootstrap only inserts a user and reads roles. It can use the runtime URL. It does not receive the migration URL.

## Test plan and acceptance checklist

Checks use real PostgreSQL roles. Mocked authorization does not count. `apps/api/test/history-security.e2e-spec.ts` repeats the history checks for `destination_field_changes`, `carrier_field_changes`, `vessel_field_changes`, and `voyage_field_changes`. It passed locally. CI has not run it.

- [x] `act_runtime` can `SELECT` history on all four tables, and a normal Master update through the API inserts a row on each table.
- [x] `act_runtime` `UPDATE` fails with SQLSTATE `42501` on all four history tables.
- [x] `act_runtime` `DELETE` fails with `42501` on all four history tables.
- [x] `act_runtime` `TRUNCATE` fails with `42501` on all four history tables.
- [x] `act_runtime` `ALTER TABLE ... DISABLE TRIGGER USER` and `ALTER TABLE ... OWNER TO` fail with `42501` on all four tables. `DROP TRIGGER` and `CREATE OR REPLACE FUNCTION` were not issued as separate statements.
- [x] `act_runtime` `GRANT UPDATE` on each history table returns `42501` or warning `01007`, and `has_table_privilege(..., 'UPDATE')` stays false.
- [x] `act_runtime` `CREATE TABLE` in schema `public` fails with `42501`. `SELECT` on `_prisma_migrations` fails with `42501`.
- [x] `prisma migrate deploy` succeeded locally as `act_migrate` on `act`, with no `CREATEDB` attribute and no shadow database. The same command as `act_test_owner` created the `act_test` tables. `act_migrate` does not own those tables. CI database `act_migrate_ci` was not created in this session.
- [x] Public tables in `act_test`, including the four history tables, are owned by `act_test_owner`. The counterfactual disable-as-non-owner was not executed.
- [x] Before the suite, the test setup connects with `DATABASE_URL` and requires `current_database() = act_test` and `current_user = act_runtime`. The security test uses that same URL.
- [x] A Destination, Carrier, Vessel, and Voyage update through that Nest process inserts history.
- [x] Fixture cleanup, `setval`, permission writes, and audit reads use `TEST_DATABASE_URL` as `act_test_owner`. `parseEnv` does not read that variable. The Vitest process still has it, because the harness and Nest share one process. `main.ts` refuses to start the API when it is set.
- [ ] The cleanup client throws unless `current_database()` is `act_test` and `current_user` is `act_test_owner`. Every owner call in the passing tests hits that check on `act_test`. This session did not point the client at `act` to demonstrate the refusal.
- [x] Cleanup does not set `session_replication_role`. A thrown owner transaction that disables `destination_field_changes_append_only` rolls back, and `tgenabled` stays `O`.
- [x] All four history tables have the same runtime denial results, the same row trigger shape, and a `BEFORE TRUNCATE` statement trigger.
- [x] Runtime denials are `42501`. The owner `UPDATE` is not `42501` and its message matches the append-only error. A privilege failure is not accepted when the error is that exception.

## Rollback

**APPROVED.** Production rollback has not been exercised. Local recovery of database `act` is the custom-format dump taken before the ownership transfer.

- Before the API restart, rollback is a decision not to restart. Roles and grants may remain. The running pools are still the superuser.
- After a failed runtime restart, restore the previous URL and restart again. Do not drop `act`.
- Dropping the new roles is optional and happens only after the API is confirmed on a working credential. Dropping them is not required to restore service.
- The `TRUNCATE` triggers do not block the superuser from restoring service.

## Operational procedures

**APPROVED for local and CI. Production secret storage is PENDING OPERATIONAL INPUT.**

- Keep the application runtime and migration URLs in the secret store. Local `.env` stays uncommitted.
- Give the application platform only the runtime URL.
- Give the migration job only the migration URL.
- Give `TEST_DATABASE_URL` only to local and CI test runners, and only for database `act_test`. Do not create `act_test_owner` in production. Do not grant `SET` on `session_replication_role`.
- Create `act_shadow` once with the bootstrap superuser and store its URL only with the local migration configuration.
- After a new history table is added, review the migration for `SELECT` and `INSERT` only, both trigger forms, and ownership by `act_migrate`.
- Rotate the runtime password by restarting onto the new password before retiring the old one.
- Do not use the runtime credential for maintenance `psql`.

## KNOWN LIMITATIONS

- `act` is a superuser. It can read, change, truncate, or disable history, and it can ignore grants.
- `act_migrate` owns the tables. While the triggers are enabled they fire for the owner too, but the owner can disable or replace them and then modify history.
- `act_test_owner` can disable triggers on tables it owns in `act_test`. That ability is table ownership, not database ownership. If `act_migrate` owned those tables, `DISABLE TRIGGER` would fail for `act_test_owner`. The four-name procedure and the `current_database() = 'act_test'` check are client rules. A commit between `DISABLE` and `ENABLE` would leave those triggers off until they are enabled again or the database is destroyed. This role is not created in production.
- No role is granted `SET` on `session_replication_role`. A superuser can still set it and skip ordinary triggers and foreign-key checks for its own session.
- The controls do not stop a PostgreSQL administrator.
- `security_audit_events` has no append-only trigger in this design.
- Production hosting and the production secret store are not described in this repository. Production role creation, backup, and credential rotation remain **PENDING OPERATIONAL INPUT**.
- Local `migrate deploy` was executed as `act_migrate` on `act` and as `act_test_owner` on `act_test`. The reduced grants were checked with those roles. `prisma migrate dev` was not run, so `act_shadow` has not been reset by Prisma.
- Changing `.env` does not move a pool that is already open. The developer API uses `act_runtime` only after that process is restarted.
- The cleanup identity check was executed against `act_test`. It was not executed by pointing `TEST_DATABASE_URL` at `act`.

## Unresolved decisions

The role, grant, ownership, CI, and cleanup decisions in this document are approved and implemented locally. Production credential storage and the production restart remain **PENDING OPERATIONAL INPUT**. No production secret-store product is named here because the repository does not contain one.

Remaining operational questions:

- Decide where production stores the runtime and migration URLs.
- Decide whether a later change should also make `security_audit_events` append-only. That is not part of this design.
