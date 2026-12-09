-- FD-S18 quantity reduction.
-- Active bookings stay at quantity >= 1.
-- Quantity 0 is allowed only for cancellation_kind = reduction.
-- FD-S17 kinds user and system_cascade stay quantity >= 1.
-- Allocation quantity stays >= 1. Reduction to zero releases the row and keeps its quantity.

ALTER TABLE actual_bookings DROP CONSTRAINT actual_bookings_quantity_check;
ALTER TABLE actual_bookings DROP CONSTRAINT actual_bookings_cancellation_kind_check;
ALTER TABLE actual_bookings DROP CONSTRAINT actual_bookings_cancel_pair_check;

ALTER TABLE actual_bookings ADD CONSTRAINT actual_bookings_quantity_check CHECK (
  (status = 'active' AND quantity >= 1)
  OR (status = 'cancelled' AND cancellation_kind IN ('user', 'system_cascade') AND quantity >= 1)
  OR (status = 'cancelled' AND cancellation_kind = 'reduction' AND quantity = 0)
);

ALTER TABLE actual_bookings ADD CONSTRAINT actual_bookings_cancellation_kind_check CHECK (
  cancellation_kind IS NULL OR cancellation_kind IN ('user', 'system_cascade', 'reduction')
);

ALTER TABLE actual_bookings ADD CONSTRAINT actual_bookings_cancel_pair_check CHECK (
  (
    status = 'active'
    AND quantity >= 1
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
    AND cancelled_by_user_id IS NOT NULL
    AND (
      (
        cancellation_kind = 'user'
        AND quantity >= 1
        AND initiated_by_actual_booking_id IS NULL
      )
      OR (
        cancellation_kind = 'system_cascade'
        AND quantity >= 1
        AND initiated_by_actual_booking_id IS NOT NULL
      )
      OR (
        cancellation_kind = 'reduction'
        AND quantity = 0
        AND initiated_by_actual_booking_id IS NULL
      )
    )
  )
);

ALTER TABLE actual_booking_events DROP CONSTRAINT actual_booking_events_event_check;
ALTER TABLE actual_booking_events DROP CONSTRAINT actual_booking_events_kind_check;

ALTER TABLE actual_booking_events ADD CONSTRAINT actual_booking_events_event_check CHECK (
  event IN ('created', 'updated', 'cancelled', 'quantity_reduced')
);

ALTER TABLE actual_booking_events ADD CONSTRAINT actual_booking_events_kind_check CHECK (
  cancellation_kind IS NULL OR cancellation_kind IN ('user', 'system_cascade', 'reduction')
);

ALTER TABLE allocation_events DROP CONSTRAINT allocation_events_event_check;

ALTER TABLE allocation_events ADD CONSTRAINT allocation_events_event_check CHECK (
  event IN ('reserved', 'confirmed', 'released', 'quantity_reduced')
);

CREATE TABLE actual_booking_reductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actual_booking_id uuid NOT NULL,
  allocation_id uuid NOT NULL,
  container_type text NOT NULL,
  previous_quantity integer NOT NULL,
  new_quantity integer NOT NULL,
  returned_quantity integer NOT NULL,
  reason text NOT NULL,
  reason_kind text NOT NULL,
  actor_user_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT actual_booking_reductions_container_type_check CHECK (container_type IN ('20GP', '40DC', '40HC')),
  CONSTRAINT actual_booking_reductions_previous_check CHECK (previous_quantity >= 1),
  CONSTRAINT actual_booking_reductions_new_check CHECK (new_quantity >= 0 AND new_quantity < previous_quantity),
  CONSTRAINT actual_booking_reductions_returned_check CHECK (returned_quantity = previous_quantity - new_quantity),
  CONSTRAINT actual_booking_reductions_reason_check CHECK (char_length(btrim(reason)) > 0),
  CONSTRAINT actual_booking_reductions_kind_check CHECK (
    (reason_kind = 'reduction' AND new_quantity > 0)
    OR (reason_kind = 'cancellation' AND new_quantity = 0)
  ),
  CONSTRAINT actual_booking_reductions_actual_booking_id_fkey FOREIGN KEY (actual_booking_id) REFERENCES actual_bookings (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT actual_booking_reductions_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES allocations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT actual_booking_reductions_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX actual_booking_reductions_actual_booking_id_idx ON actual_booking_reductions (actual_booking_id, created_at DESC);
CREATE INDEX actual_booking_reductions_allocation_id_idx ON actual_booking_reductions (allocation_id);
CREATE INDEX actual_booking_reductions_actor_user_id_idx ON actual_booking_reductions (actor_user_id);

CREATE FUNCTION actual_booking_reductions_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'actual_booking_reductions is append-only' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER actual_booking_reductions_append_only
BEFORE UPDATE OR DELETE ON actual_booking_reductions
FOR EACH ROW
EXECUTE FUNCTION actual_booking_reductions_append_only();

CREATE TRIGGER actual_booking_reductions_no_truncate
BEFORE TRUNCATE ON actual_booking_reductions
FOR EACH STATEMENT
EXECUTE FUNCTION actual_booking_reductions_append_only();

GRANT SELECT, INSERT ON TABLE actual_booking_reductions TO act_runtime;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE actual_booking_reductions FROM act_runtime;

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
    'cutoff_delete'
  )
);
