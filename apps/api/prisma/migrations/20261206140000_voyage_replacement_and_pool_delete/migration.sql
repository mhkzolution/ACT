-- Voyage replacement history and the eligible monthly-pool delete function.
-- The migration role owns the function. Do not set a hard-coded owner.
-- act_runtime does not receive DELETE on any table.

CREATE TABLE allocation_voyage_replacements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id uuid NOT NULL,
  previous_voyage_id uuid NOT NULL,
  new_voyage_id uuid NOT NULL,
  reason text NOT NULL,
  actor_user_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT allocation_voyage_replacements_reason_check CHECK (char_length(btrim(reason)) > 0),
  CONSTRAINT allocation_voyage_replacements_key_check CHECK (char_length(idempotency_key) > 0),
  CONSTRAINT allocation_voyage_replacements_voyages_differ_check CHECK (previous_voyage_id <> new_voyage_id),
  CONSTRAINT allocation_voyage_replacements_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES allocations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT allocation_voyage_replacements_previous_voyage_id_fkey FOREIGN KEY (previous_voyage_id) REFERENCES voyages (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT allocation_voyage_replacements_new_voyage_id_fkey FOREIGN KEY (new_voyage_id) REFERENCES voyages (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT allocation_voyage_replacements_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX allocation_voyage_replacements_allocation_id_idx ON allocation_voyage_replacements (allocation_id);
CREATE INDEX allocation_voyage_replacements_actor_user_id_idx ON allocation_voyage_replacements (actor_user_id);
CREATE INDEX allocation_voyage_replacements_previous_voyage_id_idx ON allocation_voyage_replacements (previous_voyage_id);
CREATE INDEX allocation_voyage_replacements_new_voyage_id_idx ON allocation_voyage_replacements (new_voyage_id);

CREATE FUNCTION allocation_voyage_replacements_reject_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'allocation voyage replacement history is append-only' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER allocation_voyage_replacements_append_only
BEFORE UPDATE OR DELETE ON allocation_voyage_replacements
FOR EACH ROW
EXECUTE FUNCTION allocation_voyage_replacements_reject_mutation();

CREATE TRIGGER allocation_voyage_replacements_no_truncate
BEFORE TRUNCATE ON allocation_voyage_replacements
FOR EACH STATEMENT
EXECUTE FUNCTION allocation_voyage_replacements_reject_mutation();

GRANT SELECT, INSERT ON TABLE allocation_voyage_replacements TO act_runtime;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE allocation_voyage_replacements FROM act_runtime;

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
    'voyage_replacement'
  )
);

CREATE FUNCTION public.delete_monthly_pool_if_eligible(p_pool_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_found integer;
BEGIN
  IF p_pool_id IS NULL THEN
    RAISE EXCEPTION 'Monthly Pool not found' USING ERRCODE = 'P0002';
  END IF;
  IF session_user <> 'act_runtime' THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.monthly_pools
  WHERE id = p_pool_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Monthly Pool not found' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (SELECT 1 FROM public.allocations WHERE monthly_pool_id = p_pool_id) THEN
    RAISE EXCEPTION 'Monthly Pool has allocations' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.spare_bookings WHERE monthly_pool_id = p_pool_id) THEN
    RAISE EXCEPTION 'Monthly Pool is linked to a Spare Booking' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.monthly_pool_quantity_changes WHERE monthly_pool_id = p_pool_id) THEN
    RAISE EXCEPTION 'Monthly Pool quantity history must be retained' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.monthly_pool_quantities WHERE monthly_pool_id = p_pool_id;
  DELETE FROM public.monthly_pools WHERE id = p_pool_id;
  GET DIAGNOSTICS v_found = ROW_COUNT;
  IF v_found <> 1 THEN
    RAISE EXCEPTION 'Monthly Pool not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_monthly_pool_if_eligible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_monthly_pool_if_eligible(uuid) TO act_runtime;
