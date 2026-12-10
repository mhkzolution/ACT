-- Add tracking_event.create and explicit manage grants for all four roles.
-- Existing permissions and grants are not updated or deleted.
-- A matching row is left in place. A conflicting row fails the migration.

SELECT pg_advisory_xact_lock(20261210140000);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "permissions"
        WHERE "id" = '20000000-0000-4000-8000-000000000045'::uuid
           OR "key" = 'tracking_event.create'
    ) AND NOT EXISTS (
        SELECT 1
        FROM "permissions"
        WHERE "id" = '20000000-0000-4000-8000-000000000045'::uuid
          AND "key" = 'tracking_event.create'
          AND "resource" = 'tracking_event'
          AND "action" = 'create'
    ) THEN
        RAISE EXCEPTION 'tracking_event.create permission row does not match the approved definition'
            USING ERRCODE = '23514';
    END IF;
END $$;

INSERT INTO "permissions" ("id", "key", "resource", "action")
SELECT '20000000-0000-4000-8000-000000000045'::uuid,
       'tracking_event.create',
       'tracking_event',
       'create'
WHERE NOT EXISTS (
    SELECT 1
    FROM "permissions"
    WHERE "id" = '20000000-0000-4000-8000-000000000045'::uuid
       OR "key" = 'tracking_event.create'
);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "role_permissions"
        WHERE "permission_id" = '20000000-0000-4000-8000-000000000045'::uuid
          AND "role_id" IN (
              '10000000-0000-4000-8000-000000000001'::uuid,
              '10000000-0000-4000-8000-000000000002'::uuid,
              '10000000-0000-4000-8000-000000000003'::uuid,
              '10000000-0000-4000-8000-000000000004'::uuid
          )
          AND "effect" <> 'manage'
    ) THEN
        RAISE EXCEPTION 'tracking_event.create grant has an unexpected effect'
            USING ERRCODE = '23514';
    END IF;
END $$;

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect")
SELECT target.role_id,
       '20000000-0000-4000-8000-000000000045'::uuid,
       'manage'::"permission_effect"
FROM (
    VALUES
        ('10000000-0000-4000-8000-000000000001'::uuid),
        ('10000000-0000-4000-8000-000000000002'::uuid),
        ('10000000-0000-4000-8000-000000000003'::uuid),
        ('10000000-0000-4000-8000-000000000004'::uuid)
) AS target(role_id)
WHERE NOT EXISTS (
    SELECT 1
    FROM "role_permissions" AS permission_grant
    WHERE permission_grant."role_id" = target.role_id
      AND permission_grant."permission_id" = '20000000-0000-4000-8000-000000000045'::uuid
);
