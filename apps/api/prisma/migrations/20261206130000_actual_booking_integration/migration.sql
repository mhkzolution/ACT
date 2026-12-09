-- Actual Booking is a separate record from Spare Booking.
-- The link is one Actual Booking to one Allocation and cannot be cleared or replaced.

CREATE TABLE actual_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  container_type text NOT NULL,
  quantity integer NOT NULL,
  status text NOT NULL DEFAULT 'active',
  cancel_reason text,
  cancelled_at timestamptz(3),
  cancellation_kind text,
  initiated_by_actual_booking_id uuid,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by_user_id uuid NOT NULL,
  cancelled_by_user_id uuid,
  CONSTRAINT actual_bookings_version_check CHECK (version >= 1),
  CONSTRAINT actual_bookings_container_type_check CHECK (container_type IN ('20GP', '40DC', '40HC')),
  CONSTRAINT actual_bookings_quantity_check CHECK (quantity >= 1),
  CONSTRAINT actual_bookings_status_check CHECK (status IN ('active', 'cancelled')),
  CONSTRAINT actual_bookings_cancellation_kind_check CHECK (
    cancellation_kind IS NULL OR cancellation_kind IN ('user', 'system_cascade')
  ),
  CONSTRAINT actual_bookings_cancel_pair_check CHECK (
    (
      status = 'active'
      AND cancelled_at IS NULL
      AND cancel_reason IS NULL
      AND cancellation_kind IS NULL
      AND cancelled_by_user_id IS NULL
      AND initiated_by_actual_booking_id IS NULL
    )
    OR (
      status = 'cancelled'
      AND cancelled_at IS NOT NULL
      AND cancel_reason IS NOT NULL
      AND char_length(btrim(cancel_reason)) > 0
      AND cancellation_kind IN ('user', 'system_cascade')
      AND cancelled_by_user_id IS NOT NULL
      AND (
        (cancellation_kind = 'user' AND initiated_by_actual_booking_id IS NULL)
        OR (cancellation_kind = 'system_cascade' AND initiated_by_actual_booking_id IS NOT NULL)
      )
    )
  ),
  CONSTRAINT actual_bookings_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT actual_bookings_cancelled_by_user_id_fkey FOREIGN KEY (cancelled_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT actual_bookings_initiated_by_fkey FOREIGN KEY (initiated_by_actual_booking_id) REFERENCES actual_bookings (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX actual_bookings_created_by_user_id_idx ON actual_bookings (created_by_user_id);
CREATE INDEX actual_bookings_status_idx ON actual_bookings (status);

CREATE TABLE actual_booking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actual_booking_id uuid NOT NULL,
  event text NOT NULL,
  container_type text NOT NULL,
  quantity integer NOT NULL,
  reason text,
  cancellation_kind text,
  initiated_by_actual_booking_id uuid,
  actor_user_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT actual_booking_events_event_check CHECK (event IN ('created', 'updated', 'cancelled')),
  CONSTRAINT actual_booking_events_container_type_check CHECK (container_type IN ('20GP', '40DC', '40HC')),
  CONSTRAINT actual_booking_events_quantity_check CHECK (quantity >= 1),
  CONSTRAINT actual_booking_events_reason_check CHECK (reason IS NULL OR char_length(btrim(reason)) > 0),
  CONSTRAINT actual_booking_events_kind_check CHECK (
    cancellation_kind IS NULL OR cancellation_kind IN ('user', 'system_cascade')
  ),
  CONSTRAINT actual_booking_events_actual_booking_id_fkey FOREIGN KEY (actual_booking_id) REFERENCES actual_bookings (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT actual_booking_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX actual_booking_events_actual_booking_id_idx ON actual_booking_events (actual_booking_id);
CREATE INDEX actual_booking_events_actor_user_id_idx ON actual_booking_events (actor_user_id);

ALTER TABLE allocations
  ADD CONSTRAINT allocations_actual_booking_id_fkey
  FOREIGN KEY (actual_booking_id) REFERENCES actual_bookings (id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX allocations_actual_booking_id_key
  ON allocations (actual_booking_id)
  WHERE actual_booking_id IS NOT NULL;

CREATE FUNCTION allocations_keep_actual_booking_link() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.actual_booking_id IS NOT NULL AND NEW.actual_booking_id IS DISTINCT FROM OLD.actual_booking_id THEN
    RAISE EXCEPTION 'Actual Booking link cannot be changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER allocations_keep_actual_booking_link
BEFORE UPDATE ON allocations
FOR EACH ROW
EXECUTE FUNCTION allocations_keep_actual_booking_link();

CREATE FUNCTION actual_booking_events_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'actual_booking_events is append-only' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER actual_booking_events_append_only
BEFORE UPDATE OR DELETE ON actual_booking_events
FOR EACH ROW
EXECUTE FUNCTION actual_booking_events_append_only();

CREATE TRIGGER actual_booking_events_no_truncate
BEFORE TRUNCATE ON actual_booking_events
FOR EACH STATEMENT
EXECUTE FUNCTION actual_booking_events_append_only();

ALTER TABLE idempotency_records DROP CONSTRAINT idempotency_records_operation_check;
ALTER TABLE idempotency_records ADD CONSTRAINT idempotency_records_operation_check CHECK (
  operation IN (
    'reserve',
    'confirm',
    'release',
    'spare_booking_cancel',
    'actual_booking_cancel',
    'actual_booking_link',
    'actual_booking_update'
  )
);

GRANT SELECT, INSERT, UPDATE ON TABLE actual_bookings TO act_runtime;
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE actual_bookings FROM act_runtime;

GRANT SELECT, INSERT ON TABLE actual_booking_events TO act_runtime;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE actual_booking_events FROM act_runtime;
