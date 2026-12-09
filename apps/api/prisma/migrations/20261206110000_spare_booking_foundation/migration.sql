-- Spare Booking foundation.
-- A Monthly Pool links to at most one Spare Booking.
-- Voyages belong to allocations, which must use that same pool.
-- Destination stays on the Monthly Pool.
-- Reserve, Confirm, Release, cancellation, and quantity totals are not this migration.
-- Runtime cannot insert allocations until a later Reserve command grants that privilege.

CREATE TABLE "spare_bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "monthly_pool_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,

    CONSTRAINT "spare_bookings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "spare_bookings_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "spare_bookings_cancellation" CHECK (
        ("cancelled_at" IS NULL AND "cancel_reason" IS NULL)
        OR (
            "cancelled_at" IS NOT NULL
            AND "cancel_reason" IS NOT NULL
            AND char_length(btrim("cancel_reason")) > 0
        )
    )
);

CREATE UNIQUE INDEX "spare_bookings_one_pool" ON "spare_bookings" ("monthly_pool_id") WHERE "monthly_pool_id" IS NOT NULL;
CREATE UNIQUE INDEX "spare_bookings_id_monthly_pool_id_key" ON "spare_bookings" ("id", "monthly_pool_id");
CREATE INDEX "spare_bookings_created_by_user_id_idx" ON "spare_bookings"("created_by_user_id");

CREATE TABLE "allocations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "spare_booking_id" UUID NOT NULL,
    "monthly_pool_id" UUID NOT NULL,
    "voyage_id" UUID NOT NULL,
    "container_type" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "actual_booking_id" UUID,
    "released_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "allocations_type" CHECK ("container_type" IN ('20GP', '40DC', '40HC')),
    CONSTRAINT "allocations_quantity_positive" CHECK ("quantity" >= 1),
    CONSTRAINT "allocations_status" CHECK ("status" IN ('reserved', 'confirmed', 'released'))
);

CREATE UNIQUE INDEX "allocations_monthly_pool_id_voyage_id_container_type_key"
    ON "allocations" ("monthly_pool_id", "voyage_id", "container_type");
CREATE INDEX "allocations_spare_booking_id_idx" ON "allocations"("spare_booking_id");
CREATE INDEX "allocations_voyage_id_idx" ON "allocations"("voyage_id");

ALTER TABLE "spare_bookings"
    ADD CONSTRAINT "spare_bookings_monthly_pool_id_fkey"
    FOREIGN KEY ("monthly_pool_id") REFERENCES "monthly_pools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spare_bookings"
    ADD CONSTRAINT "spare_bookings_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "allocations"
    ADD CONSTRAINT "allocations_spare_booking_id_fkey"
    FOREIGN KEY ("spare_booking_id") REFERENCES "spare_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "allocations"
    ADD CONSTRAINT "allocations_monthly_pool_id_fkey"
    FOREIGN KEY ("monthly_pool_id") REFERENCES "monthly_pools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "allocations"
    ADD CONSTRAINT "allocations_voyage_id_fkey"
    FOREIGN KEY ("voyage_id") REFERENCES "voyages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "allocations"
    ADD CONSTRAINT "allocations_booking_pool_fkey"
    FOREIGN KEY ("spare_booking_id", "monthly_pool_id")
    REFERENCES "spare_bookings" ("id", "monthly_pool_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "spare_bookings_reject_pool_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."monthly_pool_id" IS NOT NULL AND NEW."monthly_pool_id" IS DISTINCT FROM OLD."monthly_pool_id" THEN
        RAISE EXCEPTION 'spare booking monthly pool is immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "spare_bookings_pool_immutable"
BEFORE UPDATE ON "spare_bookings"
FOR EACH ROW EXECUTE FUNCTION "spare_bookings_reject_pool_change"();

GRANT SELECT, INSERT, UPDATE ON TABLE "spare_bookings" TO "act_runtime";
REVOKE DELETE, TRUNCATE ON TABLE "spare_bookings" FROM "act_runtime";

GRANT SELECT ON TABLE "allocations" TO "act_runtime";
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "allocations" FROM "act_runtime";
