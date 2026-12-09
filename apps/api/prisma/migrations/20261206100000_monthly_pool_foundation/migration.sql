-- Monthly Pool foundation. Does not create Spare Bookings, allocations, or idempotency records.
-- month_start stored as the first calendar day is a technical assumption, not a business rule.
-- There is no unique constraint on carrier, destination, and month.

CREATE TABLE "monthly_pools" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "carrier_id" UUID NOT NULL,
    "destination_id" UUID NOT NULL,
    "month_start" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,

    CONSTRAINT "monthly_pools_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "monthly_pools_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "monthly_pools_month_start_first_day" CHECK ("month_start" = date_trunc('month', "month_start")::date)
);

CREATE TABLE "monthly_pool_quantities" (
    "monthly_pool_id" UUID NOT NULL,
    "container_type" TEXT NOT NULL,
    "agreed_quantity" INTEGER NOT NULL,

    CONSTRAINT "monthly_pool_quantities_pkey" PRIMARY KEY ("monthly_pool_id", "container_type"),
    CONSTRAINT "monthly_pool_quantities_type" CHECK ("container_type" IN ('20GP', '40DC', '40HC')),
    CONSTRAINT "monthly_pool_quantities_agreed_nonnegative" CHECK ("agreed_quantity" >= 0)
);

CREATE TABLE "monthly_pool_quantity_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "monthly_pool_id" UUID NOT NULL,
    "container_type" TEXT NOT NULL,
    "previous_agreed" INTEGER,
    "new_agreed" INTEGER NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "monthly_pool_quantity_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "monthly_pool_quantity_changes_type" CHECK ("container_type" IN ('20GP', '40DC', '40HC')),
    CONSTRAINT "monthly_pool_quantity_changes_quantities" CHECK (
        "new_agreed" >= 0 AND ("previous_agreed" IS NULL OR "previous_agreed" >= 0)
    ),
    CONSTRAINT "monthly_pool_quantity_changes_opening" CHECK (
        ("previous_agreed" IS NULL AND "reason" IS NULL)
        OR (
            "previous_agreed" IS NOT NULL
            AND "reason" IS NOT NULL
            AND char_length(btrim("reason")) > 0
        )
    )
);

CREATE INDEX "monthly_pools_carrier_id_idx" ON "monthly_pools"("carrier_id");
CREATE INDEX "monthly_pools_destination_id_idx" ON "monthly_pools"("destination_id");
CREATE INDEX "monthly_pools_month_start_idx" ON "monthly_pools"("month_start");
CREATE INDEX "monthly_pools_created_by_user_id_idx" ON "monthly_pools"("created_by_user_id");
CREATE INDEX "monthly_pool_quantity_changes_monthly_pool_id_idx" ON "monthly_pool_quantity_changes"("monthly_pool_id");
CREATE INDEX "monthly_pool_quantity_changes_actor_user_id_idx" ON "monthly_pool_quantity_changes"("actor_user_id");

ALTER TABLE "monthly_pools"
    ADD CONSTRAINT "monthly_pools_carrier_id_fkey"
    FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "monthly_pools"
    ADD CONSTRAINT "monthly_pools_destination_id_fkey"
    FOREIGN KEY ("destination_id") REFERENCES "destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "monthly_pools"
    ADD CONSTRAINT "monthly_pools_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "monthly_pool_quantities"
    ADD CONSTRAINT "monthly_pool_quantities_monthly_pool_id_fkey"
    FOREIGN KEY ("monthly_pool_id") REFERENCES "monthly_pools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "monthly_pool_quantity_changes"
    ADD CONSTRAINT "monthly_pool_quantity_changes_monthly_pool_id_fkey"
    FOREIGN KEY ("monthly_pool_id") REFERENCES "monthly_pools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "monthly_pool_quantity_changes"
    ADD CONSTRAINT "monthly_pool_quantity_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "monthly_pools_reject_destination_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."destination_id" IS DISTINCT FROM OLD."destination_id" THEN
        RAISE EXCEPTION 'monthly pool destination is immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "monthly_pools_destination_immutable"
BEFORE UPDATE ON "monthly_pools"
FOR EACH ROW EXECUTE FUNCTION "monthly_pools_reject_destination_change"();

CREATE FUNCTION "monthly_pool_quantity_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'monthly pool quantity history is append-only';
END;
$$;

CREATE TRIGGER "monthly_pool_quantity_changes_append_only"
BEFORE UPDATE OR DELETE ON "monthly_pool_quantity_changes"
FOR EACH ROW EXECUTE FUNCTION "monthly_pool_quantity_changes_reject_mutation"();

CREATE TRIGGER "monthly_pool_quantity_changes_no_truncate"
BEFORE TRUNCATE ON "monthly_pool_quantity_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "monthly_pool_quantity_changes_reject_mutation"();

GRANT SELECT, INSERT, UPDATE ON TABLE
    "monthly_pools",
    "monthly_pool_quantities"
TO "act_runtime";

GRANT SELECT, INSERT ON TABLE "monthly_pool_quantity_changes" TO "act_runtime";

REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE
    "monthly_pool_quantity_changes"
FROM "act_runtime";

REVOKE DELETE, TRUNCATE ON TABLE
    "monthly_pools",
    "monthly_pool_quantities"
FROM "act_runtime";
