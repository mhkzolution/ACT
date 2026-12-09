-- Grant doc_task.manage to ADMIN and CS only when the row is absent.
-- A tracking row records a grant inserted by this migration.
-- Pre-existing grants are not tracked and are not changed.
-- SUPER_ADMIN and DOC are not read or written.
-- Rollback is doc_task_manage_reconciliation_rollback(). This file does not call it.

SELECT pg_advisory_xact_lock(20261206200000);

CREATE TABLE IF NOT EXISTS "doc_task_manage_reconciliation" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "migration_name" TEXT NOT NULL,
    "inserted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "doc_task_manage_reconciliation_pkey" PRIMARY KEY ("role_id", "permission_id"),
    CONSTRAINT "doc_task_manage_reconciliation_role_id_fkey"
        FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "doc_task_manage_reconciliation_permission_id_fkey"
        FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

REVOKE ALL ON TABLE "doc_task_manage_reconciliation" FROM PUBLIC;
REVOKE ALL ON TABLE "doc_task_manage_reconciliation" FROM "act_runtime";

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "role_permissions" AS permission_grant
        WHERE permission_grant."permission_id" = '20000000-0000-4000-8000-000000000017'::uuid
          AND permission_grant."role_id" IN (
              '10000000-0000-4000-8000-000000000002'::uuid,
              '10000000-0000-4000-8000-000000000003'::uuid
          )
          AND permission_grant."effect" <> 'manage'
    ) THEN
        RAISE EXCEPTION 'doc_task.manage reconciliation found an unexpected effect'
            USING ERRCODE = '23514';
    END IF;
END $$;

WITH missing AS (
    SELECT target.role_id
    FROM (
        VALUES
            ('10000000-0000-4000-8000-000000000002'::uuid),
            ('10000000-0000-4000-8000-000000000003'::uuid)
    ) AS target(role_id)
    WHERE NOT EXISTS (
        SELECT 1
        FROM "role_permissions" AS permission_grant
        WHERE permission_grant."role_id" = target.role_id
          AND permission_grant."permission_id" = '20000000-0000-4000-8000-000000000017'::uuid
    )
),
inserted AS (
    INSERT INTO "role_permissions" ("role_id", "permission_id", "effect")
    SELECT missing.role_id,
           '20000000-0000-4000-8000-000000000017'::uuid,
           'manage'
    FROM missing
    RETURNING "role_id", "permission_id"
)
INSERT INTO "doc_task_manage_reconciliation" ("role_id", "permission_id", "migration_name")
SELECT inserted."role_id",
       inserted."permission_id",
       '20261206200000_doc_task_manage_admin_cs'
FROM inserted
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

CREATE OR REPLACE FUNCTION "doc_task_manage_reconciliation_rollback"()
RETURNS TABLE (
    "role_id" UUID,
    "permission_id" UUID,
    "effect" "permission_effect",
    "condition" TEXT
)
LANGUAGE sql
AS $$
    WITH removed AS (
        DELETE FROM "role_permissions" AS permission_grant
        USING "doc_task_manage_reconciliation" AS owned
        WHERE permission_grant."role_id" = owned."role_id"
          AND permission_grant."permission_id" = owned."permission_id"
          AND permission_grant."effect" = 'manage'
          AND owned."migration_name" = '20261206200000_doc_task_manage_admin_cs'
        RETURNING permission_grant."role_id", permission_grant."permission_id"
    ),
    cleared AS (
        DELETE FROM "doc_task_manage_reconciliation" AS owned
        USING removed
        WHERE owned."role_id" = removed."role_id"
          AND owned."permission_id" = removed."permission_id"
        RETURNING owned."role_id"
    )
    SELECT owned."role_id",
           owned."permission_id",
           permission_grant."effect",
           'preserved_changed_effect'::text
    FROM "doc_task_manage_reconciliation" AS owned
    JOIN "role_permissions" AS permission_grant
      ON permission_grant."role_id" = owned."role_id"
     AND permission_grant."permission_id" = owned."permission_id"
    WHERE owned."migration_name" = '20261206200000_doc_task_manage_admin_cs'
      AND permission_grant."effect" <> 'manage'
      AND (SELECT count(*) FROM cleared) >= 0;
$$;

REVOKE ALL ON FUNCTION "doc_task_manage_reconciliation_rollback"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "doc_task_manage_reconciliation_rollback"() FROM "act_runtime";
