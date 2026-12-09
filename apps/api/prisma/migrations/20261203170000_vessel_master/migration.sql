-- Vessel Master. One vessel belongs to exactly one carrier.
-- Does not create a Voyage table.

CREATE TYPE "vessel_status" AS ENUM ('active', 'inactive');

CREATE TABLE "vessels" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "carrier_id" UUID NOT NULL,
    "status" "vessel_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,

    CONSTRAINT "vessels_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vessels_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "vessels_code_format" CHECK (
        "code" = upper("code")
        AND char_length("code") BETWEEN 1 AND 32
        AND "code" ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$'
    ),
    CONSTRAINT "vessels_name_format" CHECK (
        "name" = btrim("name")
        AND char_length("name") BETWEEN 1 AND 200
    )
);

CREATE TABLE "vessel_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vessel_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vessel_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vessel_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE UNIQUE INDEX "vessels_code_key" ON "vessels"("code");
CREATE INDEX "vessels_carrier_id_idx" ON "vessels"("carrier_id");
CREATE INDEX "vessels_created_by_user_id_idx" ON "vessels"("created_by_user_id");
CREATE INDEX "vessels_status_idx" ON "vessels"("status");
CREATE INDEX "vessel_field_changes_vessel_id_idx" ON "vessel_field_changes"("vessel_id");
CREATE INDEX "vessel_field_changes_actor_user_id_idx" ON "vessel_field_changes"("actor_user_id");

ALTER TABLE "vessels"
    ADD CONSTRAINT "vessels_carrier_id_fkey"
    FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vessels"
    ADD CONSTRAINT "vessels_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vessel_field_changes"
    ADD CONSTRAINT "vessel_field_changes_vessel_id_fkey"
    FOREIGN KEY ("vessel_id") REFERENCES "vessels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vessel_field_changes"
    ADD CONSTRAINT "vessel_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "vessel_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'vessel history is append-only';
END;
$$;

CREATE TRIGGER "vessel_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "vessel_field_changes"
FOR EACH ROW EXECUTE FUNCTION "vessel_field_changes_reject_mutation"();

INSERT INTO "permissions" ("id", "key", "resource", "action") VALUES
    ('20000000-0000-4000-8000-000000000024', 'vessel.view', 'vessel', 'view'),
    ('20000000-0000-4000-8000-000000000025', 'vessel.create_update', 'vessel', 'create_update'),
    ('20000000-0000-4000-8000-000000000026', 'vessel_history.view', 'vessel_history', 'view');

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect") VALUES
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000024', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000024', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000024', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000024', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000025', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000025', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000025', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000025', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000026', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000026', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000026', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000026', 'deny');
