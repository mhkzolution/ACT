-- Manual Tracking Event storage.
-- Containers follow section B.2. Tracking events are insert-only except processing_status.
-- Freight booking create and cancel are not changed by this migration.
-- current_decision_id is omitted because approval_decisions does not exist.

CREATE FUNCTION normalize_container_number(original text) RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT upper(replace(btrim(COALESCE(original, ''), ' '), ' ', ''));
$$;

CREATE TABLE "containers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "freight_booking_id" UUID NOT NULL,
    "container_number_original" TEXT NOT NULL,
    "container_number_normalized" TEXT NOT NULL,
    "claim_released_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "containers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "containers_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "containers_number_normalized_check" CHECK (
        "container_number_normalized" = normalize_container_number("container_number_original")
        AND char_length("container_number_normalized") > 0
    ),
    CONSTRAINT "containers_freight_booking_id_fkey" FOREIGN KEY ("freight_booking_id") REFERENCES "freight_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "containers_freight_booking_id_idx" ON "containers"("freight_booking_id");

CREATE UNIQUE INDEX "containers_held_claim_key"
ON "containers" ("container_number_normalized")
WHERE "claim_released_at" IS NULL;

CREATE TABLE "container_tracking_states" (
    "container_id" UUID NOT NULL,
    "eta" TIMESTAMPTZ(3),
    "tracking_status" TEXT,
    "location_text" TEXT,
    "vessel_id" UUID,
    "voyage_id" UUID,
    "delay_since" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "container_tracking_states_pkey" PRIMARY KEY ("container_id"),
    CONSTRAINT "container_tracking_states_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "container_tracking_states_status_check" CHECK (
        "tracking_status" IS NULL OR "tracking_status" IN (
            'Pending',
            'Empty Picked Up',
            'Gate In',
            'Loaded',
            'In Transit',
            'Transshipment',
            'Arrived',
            'Discharged',
            'Gate Out',
            'Empty Returned',
            'Completed'
        )
    ),
    CONSTRAINT "container_tracking_states_container_id_fkey" FOREIGN KEY ("container_id") REFERENCES "containers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "container_tracking_states_vessel_id_fkey" FOREIGN KEY ("vessel_id") REFERENCES "vessels"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "container_tracking_states_voyage_id_fkey" FOREIGN KEY ("voyage_id") REFERENCES "voyages"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "container_tracking_states_vessel_id_idx" ON "container_tracking_states"("vessel_id");
CREATE INDEX "container_tracking_states_voyage_id_idx" ON "container_tracking_states"("voyage_id");

CREATE FUNCTION container_completion_pair() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    stored_completed_at timestamptz;
    stored_status text;
    status_is_completed boolean;
BEGIN
    IF TG_TABLE_NAME = 'containers' THEN
        stored_completed_at := NEW.completed_at;
        SELECT state.tracking_status
        INTO stored_status
        FROM container_tracking_states AS state
        WHERE state.container_id = NEW.id;
    ELSE
        stored_status := NEW.tracking_status;
        SELECT container.completed_at
        INTO stored_completed_at
        FROM containers AS container
        WHERE container.id = NEW.container_id;
    END IF;
    status_is_completed := stored_status IS NOT NULL AND stored_status = 'Completed';
    IF (stored_completed_at IS NOT NULL) <> status_is_completed THEN
        RAISE EXCEPTION 'completed_at must be set exactly when tracking status is Completed'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "containers_completion_pair"
AFTER INSERT OR UPDATE OF "completed_at" ON "containers"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION container_completion_pair();

CREATE CONSTRAINT TRIGGER "container_tracking_states_completion_pair"
AFTER INSERT OR UPDATE OF "tracking_status" ON "container_tracking_states"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION container_completion_pair();

CREATE TABLE "tracking_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "container_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "payload" JSONB NOT NULL,
    "processing_status" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID NOT NULL,
    CONSTRAINT "tracking_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tracking_events_source_check" CHECK ("source" IN ('manual', 'external')),
    CONSTRAINT "tracking_events_processing_status_check" CHECK (
        "processing_status" IN ('Received', 'Validating', 'Needs Review', 'Processed', 'Unmatched')
    ),
    CONSTRAINT "tracking_events_container_id_fkey" FOREIGN KEY ("container_id") REFERENCES "containers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tracking_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "tracking_events_container_id_idx" ON "tracking_events"("container_id");
CREATE INDEX "tracking_events_actor_user_id_idx" ON "tracking_events"("actor_user_id");

CREATE FUNCTION tracking_events_immutable() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
        RAISE EXCEPTION 'tracking events are immutable';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
        OR NEW.container_id IS DISTINCT FROM OLD.container_id
        OR NEW.source IS DISTINCT FROM OLD.source
        OR NEW.occurred_at IS DISTINCT FROM OLD.occurred_at
        OR NEW.received_at IS DISTINCT FROM OLD.received_at
        OR NEW.payload IS DISTINCT FROM OLD.payload
        OR NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'only processing_status may change on a tracking event';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "tracking_events_immutable"
BEFORE UPDATE OR DELETE ON "tracking_events"
FOR EACH ROW
EXECUTE FUNCTION tracking_events_immutable();

CREATE TRIGGER "tracking_events_no_truncate"
BEFORE TRUNCATE ON "tracking_events"
FOR EACH STATEMENT
EXECUTE FUNCTION tracking_events_immutable();

GRANT SELECT, INSERT, UPDATE ON TABLE "containers" TO "act_runtime";
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "containers" FROM "act_runtime";

GRANT SELECT, INSERT, UPDATE ON TABLE "container_tracking_states" TO "act_runtime";
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "container_tracking_states" FROM "act_runtime";

GRANT SELECT, INSERT, UPDATE ON TABLE "tracking_events" TO "act_runtime";
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "tracking_events" FROM "act_runtime";

ALTER TABLE idempotency_records DROP CONSTRAINT idempotency_records_operation_check;
ALTER TABLE idempotency_records ADD CONSTRAINT idempotency_records_operation_check CHECK (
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
    'tracking_event_create'
  )
);
