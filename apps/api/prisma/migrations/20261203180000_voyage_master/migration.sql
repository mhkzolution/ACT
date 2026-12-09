-- Voyage Master. A voyage belongs to exactly one vessel.
-- Carrier is derived through the vessel. This migration does not store carrier_id.
-- It does not create Booking or Space Allocation tables.

CREATE TYPE "voyage_status" AS ENUM ('active', 'inactive');

CREATE TABLE "voyages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "voyage_number" TEXT NOT NULL,
    "vessel_id" UUID NOT NULL,
    "etd" TIMESTAMPTZ(3),
    "status" "voyage_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,

    CONSTRAINT "voyages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "voyages_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "voyages_number_format" CHECK (
        "voyage_number" = upper("voyage_number")
        AND char_length("voyage_number") BETWEEN 1 AND 16
        AND "voyage_number" ~ '^[A-Z0-9]+$'
    )
);

CREATE TABLE "voyage_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "voyage_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voyage_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "voyage_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE UNIQUE INDEX "voyages_vessel_id_voyage_number_key" ON "voyages"("vessel_id", "voyage_number");
CREATE INDEX "voyages_vessel_id_idx" ON "voyages"("vessel_id");
CREATE INDEX "voyages_created_by_user_id_idx" ON "voyages"("created_by_user_id");
CREATE INDEX "voyages_status_idx" ON "voyages"("status");
CREATE INDEX "voyage_field_changes_voyage_id_idx" ON "voyage_field_changes"("voyage_id");
CREATE INDEX "voyage_field_changes_actor_user_id_idx" ON "voyage_field_changes"("actor_user_id");

ALTER TABLE "voyages"
    ADD CONSTRAINT "voyages_vessel_id_fkey"
    FOREIGN KEY ("vessel_id") REFERENCES "vessels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "voyages"
    ADD CONSTRAINT "voyages_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "voyage_field_changes"
    ADD CONSTRAINT "voyage_field_changes_voyage_id_fkey"
    FOREIGN KEY ("voyage_id") REFERENCES "voyages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "voyage_field_changes"
    ADD CONSTRAINT "voyage_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "voyage_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'voyage history is append-only';
END;
$$;

CREATE TRIGGER "voyage_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "voyage_field_changes"
FOR EACH ROW EXECUTE FUNCTION "voyage_field_changes_reject_mutation"();

INSERT INTO "permissions" ("id", "key", "resource", "action") VALUES
    ('20000000-0000-4000-8000-000000000027', 'voyage.view', 'voyage', 'view'),
    ('20000000-0000-4000-8000-000000000028', 'voyage.create_update', 'voyage', 'create_update'),
    ('20000000-0000-4000-8000-000000000029', 'voyage_history.view', 'voyage_history', 'view');

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect") VALUES
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000027', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000027', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000027', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000027', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000028', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000028', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000028', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000028', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000029', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000029', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000029', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000029', 'deny');
