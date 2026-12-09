-- Reserve writes allocations and append-only history.
-- Idempotency rows are permanent and share the successful commit.

GRANT INSERT, UPDATE ON TABLE allocations TO act_runtime;

CREATE TABLE allocation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id uuid NOT NULL,
  event text NOT NULL,
  quantity integer NOT NULL,
  actor_user_id uuid NOT NULL,
  reason text,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT allocation_events_event_check CHECK (event IN ('reserved', 'confirmed', 'released')),
  CONSTRAINT allocation_events_quantity_check CHECK (quantity >= 1),
  CONSTRAINT allocation_events_reason_check CHECK (reason IS NULL OR length(btrim(reason)) > 0),
  CONSTRAINT allocation_events_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES allocations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT allocation_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX allocation_events_allocation_id_idx ON allocation_events (allocation_id);
CREATE INDEX allocation_events_actor_user_id_idx ON allocation_events (actor_user_id);

CREATE TABLE idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  operation text NOT NULL,
  idempotency_key text NOT NULL,
  fingerprint char(64) NOT NULL,
  resource_id uuid NOT NULL,
  http_status integer NOT NULL,
  response_body jsonb NOT NULL,
  completed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT idempotency_records_operation_check CHECK (
    operation IN ('reserve', 'confirm', 'release', 'spare_booking_cancel', 'actual_booking_cancel')
  ),
  CONSTRAINT idempotency_records_fingerprint_check CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  CONSTRAINT idempotency_records_http_status_check CHECK (http_status >= 100 AND http_status <= 599),
  CONSTRAINT idempotency_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT idempotency_records_user_operation_key_key UNIQUE (user_id, operation, idempotency_key)
);

CREATE INDEX idempotency_records_user_id_idx ON idempotency_records (user_id);
CREATE INDEX idempotency_records_resource_id_idx ON idempotency_records (resource_id);

CREATE FUNCTION allocation_events_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'allocation history is append-only';
END;
$$;

CREATE TRIGGER allocation_events_append_only
BEFORE UPDATE OR DELETE ON allocation_events
FOR EACH ROW
EXECUTE FUNCTION allocation_events_append_only();

CREATE TRIGGER allocation_events_no_truncate
BEFORE TRUNCATE ON allocation_events
FOR EACH STATEMENT
EXECUTE FUNCTION allocation_events_append_only();

CREATE FUNCTION idempotency_records_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'idempotency records are append-only';
END;
$$;

CREATE TRIGGER idempotency_records_append_only
BEFORE UPDATE OR DELETE ON idempotency_records
FOR EACH ROW
EXECUTE FUNCTION idempotency_records_append_only();

CREATE TRIGGER idempotency_records_no_truncate
BEFORE TRUNCATE ON idempotency_records
FOR EACH STATEMENT
EXECUTE FUNCTION idempotency_records_append_only();

GRANT SELECT, INSERT ON TABLE allocation_events TO act_runtime;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE allocation_events FROM act_runtime;

GRANT SELECT, INSERT ON TABLE idempotency_records TO act_runtime;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE idempotency_records FROM act_runtime;
