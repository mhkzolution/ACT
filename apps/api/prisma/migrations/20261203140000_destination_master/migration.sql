-- Destination Master. Does not alter Phase 1 users, tokens, or security_audit_events.

CREATE TYPE "destination_status" AS ENUM ('active', 'inactive');
CREATE TYPE "destination_code_source" AS ENUM ('generated', 'manual');
CREATE TYPE "monthly_pool_reference_status" AS ENUM ('active', 'inactive');

CREATE SEQUENCE "destination_code_seq" AS integer START WITH 1 MINVALUE 1 MAXVALUE 999999 NO CYCLE;

CREATE TABLE "destinations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "numeric_code" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "port_code" TEXT,
    "port_name" TEXT,
    "status" "destination_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,

    CONSTRAINT "destinations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "destinations_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "destinations_numeric_range" CHECK ("numeric_code" BETWEEN 1 AND 999999),
    CONSTRAINT "destinations_code_format" CHECK ("code" = ('DST-' || lpad("numeric_code"::text, 6, '0'))),
    CONSTRAINT "destinations_country_format" CHECK ("country" ~ '^[A-Z]{2}$'),
    CONSTRAINT "destinations_port_code_format" CHECK (
        "port_code" IS NULL
        OR (
            "port_code" = upper("port_code")
            AND "port_code" ~ '^[A-Z0-9]{5}$'
            AND left("port_code", 2) = "country"
        )
    )
);

CREATE TABLE "destination_code_reservations" (
    "numeric_value" INTEGER NOT NULL,
    "source" "destination_code_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "destination_code_reservations_pkey" PRIMARY KEY ("numeric_value"),
    CONSTRAINT "destination_code_reservations_range" CHECK ("numeric_value" BETWEEN 1 AND 999999)
);

CREATE TABLE "destination_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "destination_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "destination_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "destination_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE TABLE "monthly_pool_references" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "destination_id" UUID NOT NULL,
    "status" "monthly_pool_reference_status" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "monthly_pool_references_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "destinations_code_key" ON "destinations"("code");
CREATE UNIQUE INDEX "destinations_numeric_code_key" ON "destinations"("numeric_code");
CREATE UNIQUE INDEX "destinations_port_code_key" ON "destinations"("port_code");
CREATE INDEX "destinations_created_by_user_id_idx" ON "destinations"("created_by_user_id");
CREATE INDEX "destinations_status_idx" ON "destinations"("status");
CREATE INDEX "destination_field_changes_destination_id_idx" ON "destination_field_changes"("destination_id");
CREATE INDEX "destination_field_changes_actor_user_id_idx" ON "destination_field_changes"("actor_user_id");
CREATE INDEX "monthly_pool_references_destination_id_idx" ON "monthly_pool_references"("destination_id");

ALTER TABLE "destinations"
    ADD CONSTRAINT "destinations_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "destination_field_changes"
    ADD CONSTRAINT "destination_field_changes_destination_id_fkey"
    FOREIGN KEY ("destination_id") REFERENCES "destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "destination_field_changes"
    ADD CONSTRAINT "destination_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "monthly_pool_references"
    ADD CONSTRAINT "monthly_pool_references_destination_id_fkey"
    FOREIGN KEY ("destination_id") REFERENCES "destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "destination_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'destination history is append-only';
END;
$$;

CREATE TRIGGER "destination_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "destination_field_changes"
FOR EACH ROW EXECUTE FUNCTION "destination_field_changes_reject_mutation"();

INSERT INTO "permissions" ("id", "key", "resource", "action") VALUES
    ('20000000-0000-4000-8000-000000000019', 'destination.view', 'destination', 'view'),
    ('20000000-0000-4000-8000-000000000020', 'destination.code_update', 'destination', 'code_update');

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect") VALUES
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000019', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000019', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000019', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000019', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000020', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000020', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000020', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000020', 'deny');

UPDATE "role_permissions"
SET "effect" = 'deny'
WHERE "role_id" = '10000000-0000-4000-8000-000000000004'
  AND "permission_id" = '20000000-0000-4000-8000-000000000010';

UPDATE "role_permissions"
SET "effect" = 'deny'
WHERE "role_id" IN (
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000004'
)
  AND "permission_id" = '20000000-0000-4000-8000-000000000012';
