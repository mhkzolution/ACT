-- Package B: current tracking correction.
-- Adds append-only tracking_change_history, allows tracking_manual_update,
-- and seeds tracking.current.update for ADMIN, CS, and DOC.
-- SUPER_ADMIN receives no row. Existing grants are not updated or deleted.

SELECT pg_advisory_xact_lock(20261211110000);

CREATE TABLE "tracking_change_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "container_id" UUID NOT NULL,
    "tracking_event_id" UUID,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tracking_change_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tracking_change_history_field_name_check" CHECK (
        "field_name" IN ('eta', 'tracking_status', 'location_text', 'vessel_id', 'voyage_id')
    ),
    CONSTRAINT "tracking_change_history_reason_check" CHECK (char_length(btrim("reason")) > 0)
);

CREATE INDEX "tracking_change_history_container_id_created_at_idx"
    ON "tracking_change_history"("container_id", "created_at");
CREATE INDEX "tracking_change_history_actor_user_id_idx"
    ON "tracking_change_history"("actor_user_id");
CREATE INDEX "tracking_change_history_transaction_id_idx"
    ON "tracking_change_history"("transaction_id");

ALTER TABLE "tracking_change_history"
    ADD CONSTRAINT "tracking_change_history_container_id_fkey"
        FOREIGN KEY ("container_id") REFERENCES "containers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "tracking_change_history_tracking_event_id_fkey"
        FOREIGN KEY ("tracking_event_id") REFERENCES "tracking_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "tracking_change_history_actor_user_id_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "tracking_change_history_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'tracking change history is append-only';
END;
$$;

CREATE TRIGGER "tracking_change_history_append_only"
BEFORE UPDATE OR DELETE ON "tracking_change_history"
FOR EACH ROW EXECUTE FUNCTION "tracking_change_history_reject_mutation"();

CREATE TRIGGER "tracking_change_history_no_truncate"
BEFORE TRUNCATE ON "tracking_change_history"
FOR EACH STATEMENT EXECUTE FUNCTION "tracking_change_history_reject_mutation"();

GRANT SELECT, INSERT ON TABLE "tracking_change_history" TO "act_runtime";
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "tracking_change_history" FROM "act_runtime";

ALTER TABLE "idempotency_records" DROP CONSTRAINT "idempotency_records_operation_check";
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_operation_check" CHECK (
  operation IN (
    'reserve',
    'confirm',
    'release',
    'spare_booking_cancel',
    'actual_booking_cancel',
    'actual_booking_link',
    'actual_booking_update',
    'actual_booking_reduce',
    'voyage_replacement',
    'freight_booking_create',
    'freight_booking_update',
    'freight_booking_cancel',
    'doc_task_update',
    'cutoff_create',
    'cutoff_update',
    'cutoff_delete',
    'tracking_event_create',
    'tracking_manual_update'
  )
);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "permissions"
        WHERE "id" = '20000000-0000-4000-8000-000000000047'::uuid
           OR "key" = 'tracking.current.update'
    ) AND NOT EXISTS (
        SELECT 1
        FROM "permissions"
        WHERE "id" = '20000000-0000-4000-8000-000000000047'::uuid
          AND "key" = 'tracking.current.update'
          AND "resource" = 'tracking'
          AND "action" = 'current.update'
    ) THEN
        RAISE EXCEPTION 'tracking.current.update permission row does not match the approved definition'
            USING ERRCODE = '23514';
    END IF;
END $$;

INSERT INTO "permissions" ("id", "key", "resource", "action")
SELECT '20000000-0000-4000-8000-000000000047'::uuid,
       'tracking.current.update',
       'tracking',
       'current.update'
WHERE NOT EXISTS (
    SELECT 1
    FROM "permissions"
    WHERE "id" = '20000000-0000-4000-8000-000000000047'::uuid
       OR "key" = 'tracking.current.update'
);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "role_permissions"
        WHERE "permission_id" = '20000000-0000-4000-8000-000000000047'::uuid
          AND "role_id" = '10000000-0000-4000-8000-000000000001'::uuid
    ) THEN
        RAISE EXCEPTION 'tracking.current.update must not grant SUPER_ADMIN'
            USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM "role_permissions"
        WHERE "permission_id" = '20000000-0000-4000-8000-000000000047'::uuid
          AND "role_id" IN (
              '10000000-0000-4000-8000-000000000002'::uuid,
              '10000000-0000-4000-8000-000000000003'::uuid,
              '10000000-0000-4000-8000-000000000004'::uuid
          )
          AND "effect" <> 'manage'
    ) THEN
        RAISE EXCEPTION 'tracking.current.update grant has an unexpected effect'
            USING ERRCODE = '23514';
    END IF;
END $$;

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect")
SELECT target.role_id,
       '20000000-0000-4000-8000-000000000047'::uuid,
       'manage'::"permission_effect"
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
      AND permission_grant."permission_id" = '20000000-0000-4000-8000-000000000047'::uuid
);
