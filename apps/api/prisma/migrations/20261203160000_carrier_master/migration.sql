-- Carrier Master. Does not create Vessel or Voyage tables.

CREATE TYPE "carrier_status" AS ENUM ('active', 'inactive');

CREATE TABLE "carriers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scac" TEXT,
    "contact_name" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "status" "carrier_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,

    CONSTRAINT "carriers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "carriers_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "carriers_code_format" CHECK (
        "code" = upper("code")
        AND char_length("code") BETWEEN 1 AND 32
        AND "code" ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$'
    ),
    CONSTRAINT "carriers_name_format" CHECK (
        "name" = btrim("name")
        AND char_length("name") BETWEEN 1 AND 200
    ),
    CONSTRAINT "carriers_scac_format" CHECK (
        "scac" IS NULL
        OR ("scac" = upper("scac") AND "scac" ~ '^[A-Z0-9]{4}$')
    ),
    CONSTRAINT "carriers_contact_name_format" CHECK (
        "contact_name" IS NULL
        OR (
            "contact_name" = btrim("contact_name")
            AND char_length("contact_name") BETWEEN 1 AND 200
        )
    ),
    CONSTRAINT "carriers_email_format" CHECK (
        "email" IS NULL
        OR (
            "email" = btrim("email")
            AND char_length("email") BETWEEN 3 AND 200
            AND "email" ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
        )
    ),
    CONSTRAINT "carriers_phone_format" CHECK (
        "phone" IS NULL
        OR (
            "phone" = btrim("phone")
            AND char_length("phone") BETWEEN 1 AND 40
            AND "phone" ~ '^[0-9+(). -]+$'
        )
    ),
    CONSTRAINT "carriers_address_format" CHECK (
        "address" IS NULL
        OR (
            "address" = btrim("address")
            AND char_length("address") BETWEEN 1 AND 500
        )
    )
);

CREATE TABLE "carrier_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "carrier_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "carrier_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "carrier_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE UNIQUE INDEX "carriers_code_key" ON "carriers"("code");
CREATE INDEX "carriers_created_by_user_id_idx" ON "carriers"("created_by_user_id");
CREATE INDEX "carriers_status_idx" ON "carriers"("status");
CREATE INDEX "carrier_field_changes_carrier_id_idx" ON "carrier_field_changes"("carrier_id");
CREATE INDEX "carrier_field_changes_actor_user_id_idx" ON "carrier_field_changes"("actor_user_id");

ALTER TABLE "carriers"
    ADD CONSTRAINT "carriers_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "carrier_field_changes"
    ADD CONSTRAINT "carrier_field_changes_carrier_id_fkey"
    FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "carrier_field_changes"
    ADD CONSTRAINT "carrier_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "carrier_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'carrier history is append-only';
END;
$$;

CREATE TRIGGER "carrier_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "carrier_field_changes"
FOR EACH ROW EXECUTE FUNCTION "carrier_field_changes_reject_mutation"();

INSERT INTO "permissions" ("id", "key", "resource", "action") VALUES
    ('20000000-0000-4000-8000-000000000021', 'carrier.view', 'carrier', 'view'),
    ('20000000-0000-4000-8000-000000000022', 'carrier.create_update', 'carrier', 'create_update'),
    ('20000000-0000-4000-8000-000000000023', 'carrier_history.view', 'carrier_history', 'view');

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect") VALUES
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000021', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000021', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000021', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000021', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000022', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000022', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000022', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000022', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000023', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000023', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000023', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000023', 'deny');
