-- Freight Booking, DOC Tasks, and append-only history.
-- Does not read or write Spare Space tables.
-- Email and phone snapshots may be null because contacts.email and contacts.phone are nullable.
-- contacts.contact_name is required, so a selected contact stores a name.

CREATE TYPE "freight_booking_status" AS ENUM ('draft', 'cancelled');
CREATE TYPE "doc_task_type" AS ENUM ('si', 'vgm', 'bl');
CREATE TYPE "doc_task_status" AS ENUM ('pending', 'completed', 'cancelled');

CREATE TABLE "freight_bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_number" TEXT,
    "status" "freight_booking_status" NOT NULL DEFAULT 'draft',
    "customer_id" UUID NOT NULL,
    "shipper_id" UUID,
    "consignee_id" UUID,
    "voyage_id" UUID NOT NULL,
    "customer_contact_id" UUID,
    "shipper_contact_id" UUID,
    "consignee_contact_id" UUID,
    "customer_contact_name" TEXT,
    "customer_contact_email" TEXT,
    "customer_contact_phone" TEXT,
    "shipper_contact_name" TEXT,
    "shipper_contact_email" TEXT,
    "shipper_contact_phone" TEXT,
    "consignee_contact_name" TEXT,
    "consignee_contact_email" TEXT,
    "consignee_contact_phone" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,
    CONSTRAINT "freight_bookings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "freight_bookings_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "freight_bookings_number_not_blank" CHECK ("booking_number" IS NULL OR length(btrim("booking_number")) > 0),
    CONSTRAINT "freight_bookings_cancellation_pair" CHECK (
        ("status" = 'draft' AND "cancel_reason" IS NULL AND "cancelled_at" IS NULL AND "cancelled_by_user_id" IS NULL)
        OR ("status" = 'cancelled' AND "cancel_reason" IS NOT NULL AND length(btrim("cancel_reason")) > 0 AND "cancelled_at" IS NOT NULL AND "cancelled_by_user_id" IS NOT NULL)
    ),
    CONSTRAINT "freight_bookings_customer_contact_snapshot" CHECK (
        ("customer_contact_id" IS NULL AND "customer_contact_name" IS NULL AND "customer_contact_email" IS NULL AND "customer_contact_phone" IS NULL)
        OR ("customer_contact_id" IS NOT NULL AND "customer_contact_name" IS NOT NULL)
    ),
    CONSTRAINT "freight_bookings_shipper_contact_snapshot" CHECK (
        ("shipper_contact_id" IS NULL AND "shipper_contact_name" IS NULL AND "shipper_contact_email" IS NULL AND "shipper_contact_phone" IS NULL)
        OR ("shipper_contact_id" IS NOT NULL AND "shipper_contact_name" IS NOT NULL)
    ),
    CONSTRAINT "freight_bookings_consignee_contact_snapshot" CHECK (
        ("consignee_contact_id" IS NULL AND "consignee_contact_name" IS NULL AND "consignee_contact_email" IS NULL AND "consignee_contact_phone" IS NULL)
        OR ("consignee_contact_id" IS NOT NULL AND "consignee_contact_name" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "freight_bookings_active_booking_number_key"
ON "freight_bookings" ("booking_number")
WHERE "status" <> 'cancelled' AND "booking_number" IS NOT NULL;

CREATE INDEX "freight_bookings_customer_id_idx" ON "freight_bookings"("customer_id");
CREATE INDEX "freight_bookings_shipper_id_idx" ON "freight_bookings"("shipper_id");
CREATE INDEX "freight_bookings_consignee_id_idx" ON "freight_bookings"("consignee_id");
CREATE INDEX "freight_bookings_voyage_id_idx" ON "freight_bookings"("voyage_id");
CREATE INDEX "freight_bookings_customer_contact_id_idx" ON "freight_bookings"("customer_contact_id");
CREATE INDEX "freight_bookings_shipper_contact_id_idx" ON "freight_bookings"("shipper_contact_id");
CREATE INDEX "freight_bookings_consignee_contact_id_idx" ON "freight_bookings"("consignee_contact_id");
CREATE INDEX "freight_bookings_status_idx" ON "freight_bookings"("status");
CREATE INDEX "freight_bookings_created_by_user_id_idx" ON "freight_bookings"("created_by_user_id");

ALTER TABLE "freight_bookings"
    ADD CONSTRAINT "freight_bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_shipper_id_fkey" FOREIGN KEY ("shipper_id") REFERENCES "shippers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_consignee_id_fkey" FOREIGN KEY ("consignee_id") REFERENCES "consignees"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_voyage_id_fkey" FOREIGN KEY ("voyage_id") REFERENCES "voyages"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_customer_contact_id_fkey" FOREIGN KEY ("customer_contact_id") REFERENCES "contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_shipper_contact_id_fkey" FOREIGN KEY ("shipper_contact_id") REFERENCES "contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_consignee_contact_id_fkey" FOREIGN KEY ("consignee_contact_id") REFERENCES "contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_bookings_cancelled_by_user_id_fkey" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "doc_tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "freight_booking_id" UUID NOT NULL,
    "task_type" "doc_task_type" NOT NULL,
    "status" "doc_task_status" NOT NULL DEFAULT 'pending',
    "completed_on" DATE,
    "document_number" TEXT,
    "remarks" TEXT,
    "completed_at" TIMESTAMPTZ(3),
    "completed_by_user_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "doc_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "doc_tasks_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "doc_tasks_booking_type_key" UNIQUE ("freight_booking_id", "task_type")
);

CREATE INDEX "doc_tasks_freight_booking_id_idx" ON "doc_tasks"("freight_booking_id");
CREATE INDEX "doc_tasks_completed_by_user_id_idx" ON "doc_tasks"("completed_by_user_id");

ALTER TABLE "doc_tasks"
    ADD CONSTRAINT "doc_tasks_freight_booking_id_fkey" FOREIGN KEY ("freight_booking_id") REFERENCES "freight_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "doc_tasks_completed_by_user_id_fkey" FOREIGN KEY ("completed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "freight_booking_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "freight_booking_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "freight_booking_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "freight_booking_field_changes_reason" CHECK (length(btrim("reason")) > 0)
);

CREATE INDEX "freight_booking_field_changes_freight_booking_id_idx" ON "freight_booking_field_changes"("freight_booking_id");
CREATE INDEX "freight_booking_field_changes_actor_user_id_idx" ON "freight_booking_field_changes"("actor_user_id");

ALTER TABLE "freight_booking_field_changes"
    ADD CONSTRAINT "freight_booking_field_changes_freight_booking_id_fkey" FOREIGN KEY ("freight_booking_id") REFERENCES "freight_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "freight_booking_field_changes_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "doc_task_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "doc_task_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "doc_task_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "doc_task_field_changes_reason" CHECK (length(btrim("reason")) > 0)
);

CREATE INDEX "doc_task_field_changes_doc_task_id_idx" ON "doc_task_field_changes"("doc_task_id");
CREATE INDEX "doc_task_field_changes_actor_user_id_idx" ON "doc_task_field_changes"("actor_user_id");

ALTER TABLE "doc_task_field_changes"
    ADD CONSTRAINT "doc_task_field_changes_doc_task_id_fkey" FOREIGN KEY ("doc_task_id") REFERENCES "doc_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "doc_task_field_changes_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "freight_booking_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'freight booking history is append-only';
END;
$$;

CREATE FUNCTION "doc_task_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'doc task history is append-only';
END;
$$;

CREATE TRIGGER "freight_booking_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "freight_booking_field_changes"
FOR EACH ROW EXECUTE FUNCTION "freight_booking_field_changes_reject_mutation"();
CREATE TRIGGER "freight_booking_field_changes_no_truncate"
BEFORE TRUNCATE ON "freight_booking_field_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "freight_booking_field_changes_reject_mutation"();

CREATE TRIGGER "doc_task_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "doc_task_field_changes"
FOR EACH ROW EXECUTE FUNCTION "doc_task_field_changes_reject_mutation"();
CREATE TRIGGER "doc_task_field_changes_no_truncate"
BEFORE TRUNCATE ON "doc_task_field_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "doc_task_field_changes_reject_mutation"();

GRANT SELECT, INSERT, UPDATE ON TABLE "freight_bookings", "doc_tasks" TO "act_runtime";
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "freight_bookings", "doc_tasks" FROM "act_runtime";

GRANT SELECT, INSERT ON TABLE "freight_booking_field_changes", "doc_task_field_changes" TO "act_runtime";
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE
    "freight_booking_field_changes",
    "doc_task_field_changes"
FROM "act_runtime";

ALTER TABLE "idempotency_records" DROP CONSTRAINT "idempotency_records_operation_check";
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_operation_check" CHECK (
    "operation" IN (
        'reserve',
        'confirm',
        'release',
        'spare_booking_cancel',
        'actual_booking_cancel',
        'actual_booking_link',
        'actual_booking_update',
        'voyage_replacement',
        'freight_booking_create',
        'freight_booking_update',
        'freight_booking_cancel',
        'doc_task_update'
    )
);
