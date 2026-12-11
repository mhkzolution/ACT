-- Add tracking.view for Tracking Overview reads.
-- ADMIN, CS, and DOC receive an explicit view grant.
-- SUPER_ADMIN receives no row. Existing grants are not updated or deleted.

SELECT pg_advisory_xact_lock(20261211100000);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "permissions"
        WHERE "id" = '20000000-0000-4000-8000-000000000046'::uuid
           OR "key" = 'tracking.view'
    ) AND NOT EXISTS (
        SELECT 1
        FROM "permissions"
        WHERE "id" = '20000000-0000-4000-8000-000000000046'::uuid
          AND "key" = 'tracking.view'
          AND "resource" = 'tracking'
          AND "action" = 'view'
    ) THEN
        RAISE EXCEPTION 'tracking.view permission row does not match the approved definition'
            USING ERRCODE = '23514';
    END IF;
END $$;

INSERT INTO "permissions" ("id", "key", "resource", "action")
SELECT '20000000-0000-4000-8000-000000000046'::uuid,
       'tracking.view',
       'tracking',
       'view'
WHERE NOT EXISTS (
    SELECT 1
    FROM "permissions"
    WHERE "id" = '20000000-0000-4000-8000-000000000046'::uuid
       OR "key" = 'tracking.view'
);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "role_permissions"
        WHERE "permission_id" = '20000000-0000-4000-8000-000000000046'::uuid
          AND "role_id" = '10000000-0000-4000-8000-000000000001'::uuid
    ) THEN
        RAISE EXCEPTION 'tracking.view must not grant SUPER_ADMIN'
            USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM "role_permissions"
        WHERE "permission_id" = '20000000-0000-4000-8000-000000000046'::uuid
          AND "role_id" IN (
              '10000000-0000-4000-8000-000000000002'::uuid,
              '10000000-0000-4000-8000-000000000003'::uuid,
              '10000000-0000-4000-8000-000000000004'::uuid
          )
          AND "effect" <> 'view'
    ) THEN
        RAISE EXCEPTION 'tracking.view grant has an unexpected effect'
            USING ERRCODE = '23514';
    END IF;
END $$;

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect")
SELECT target.role_id,
       '20000000-0000-4000-8000-000000000046'::uuid,
       'view'::"permission_effect"
FROM (
    VALUES
        ('10000000-0000-4000-8000-000000000002'::uuid),
        ('10000000-0000-4000-8000-000000000003'::uuid),
        ('10000000-0000-4000-8000-000000000004'::uuid)
) AS target(role_id)
WHERE NOT EXISTS (
    SELECT 1
    FROM "role_permissions" AS permission_grant
    WHERE permission_grant."role_id" = target.role_id
      AND permission_grant."permission_id" = '20000000-0000-4000-8000-000000000046'::uuid
);
