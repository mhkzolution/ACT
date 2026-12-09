-- Voyage Cut-off records and append-only history.
-- Multiple rows may share (voyage_id, cutoff_type). There is no unique constraint on that pair.
-- Delete retains the row with deleted_at so history keeps its parent.
-- Delivery jobs are outside this migration.

CREATE TYPE "cutoff_type" AS ENUM ('cy', 'si_esi', 'vgm');
CREATE TYPE "cutoff_source" AS ENUM ('manual', 'system');

CREATE TABLE "voyage_cutoffs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "voyage_id" UUID NOT NULL,
    "cutoff_type" "cutoff_type" NOT NULL,
    "cutoff_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,
    CONSTRAINT "voyage_cutoffs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "voyage_cutoffs_version_positive" CHECK ("version" >= 1)
);

CREATE INDEX "voyage_cutoffs_voyage_id_cutoff_type_idx" ON "voyage_cutoffs" ("voyage_id", "cutoff_type");
CREATE INDEX "voyage_cutoffs_voyage_id_idx" ON "voyage_cutoffs" ("voyage_id");
CREATE INDEX "voyage_cutoffs_created_by_user_id_idx" ON "voyage_cutoffs" ("created_by_user_id");

ALTER TABLE "voyage_cutoffs"
    ADD CONSTRAINT "voyage_cutoffs_voyage_id_fkey" FOREIGN KEY ("voyage_id") REFERENCES "voyages"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "voyage_cutoffs_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "voyage_cutoff_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "voyage_cutoff_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "source" "cutoff_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "voyage_cutoff_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "voyage_cutoff_field_changes_reason" CHECK (length(btrim("reason")) > 0)
);

CREATE INDEX "voyage_cutoff_field_changes_voyage_cutoff_id_idx" ON "voyage_cutoff_field_changes" ("voyage_cutoff_id");
CREATE INDEX "voyage_cutoff_field_changes_actor_user_id_idx" ON "voyage_cutoff_field_changes" ("actor_user_id");

ALTER TABLE "voyage_cutoff_field_changes"
    ADD CONSTRAINT "voyage_cutoff_field_changes_voyage_cutoff_id_fkey" FOREIGN KEY ("voyage_cutoff_id") REFERENCES "voyage_cutoffs"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "voyage_cutoff_field_changes_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "voyage_cutoff_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'voyage cutoff history is append-only';
END;
$$;

CREATE TRIGGER "voyage_cutoff_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "voyage_cutoff_field_changes"
FOR EACH ROW EXECUTE FUNCTION "voyage_cutoff_field_changes_reject_mutation"();

CREATE TRIGGER "voyage_cutoff_field_changes_no_truncate"
BEFORE TRUNCATE ON "voyage_cutoff_field_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "voyage_cutoff_field_changes_reject_mutation"();

GRANT SELECT, INSERT, UPDATE ON TABLE "voyage_cutoffs" TO "act_runtime";
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "voyage_cutoffs" FROM "act_runtime";

GRANT SELECT, INSERT ON TABLE "voyage_cutoff_field_changes" TO "act_runtime";
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "voyage_cutoff_field_changes" FROM "act_runtime";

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
        'doc_task_update',
        'cutoff_create',
        'cutoff_update',
        'cutoff_delete'
    )
);
