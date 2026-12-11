-- Section T consolidated tracking workflow.
-- Does not recreate containers, tracking state, events, history, audit, or idempotency records.
-- Does not add DOC assignment, tracking documents, or carrier credentials.

SELECT pg_advisory_xact_lock(20261211120000);

CREATE FUNCTION tracking_row_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

CREATE TABLE "tracking_event_review_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tracking_event_id" UUID NOT NULL,
    "reason_code" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tracking_event_review_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tracking_event_review_history_reason_check" CHECK (char_length(btrim("reason")) > 0)
);

CREATE TABLE "tracking_proposals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "original_event_id" UUID NOT NULL,
    "proposal_status" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID NOT NULL,
    CONSTRAINT "tracking_proposals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tracking_proposals_status_check" CHECK (
        "proposal_status" IN ('Pending', 'Approved', 'Rejected', 'Superseded')
    )
);

CREATE TABLE "proposal_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tracking_proposal_id" UUID NOT NULL,
    "eta" TIMESTAMPTZ(3),
    "tracking_status" TEXT,
    "location_text" TEXT,
    "vessel_id" UUID,
    "voyage_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID NOT NULL,
    CONSTRAINT "proposal_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "proposal_versions_status_check" CHECK (
        "tracking_status" IS NULL OR "tracking_status" IN (
            'Pending', 'Empty Picked Up', 'Gate In', 'Loaded', 'In Transit',
            'Transshipment', 'Arrived', 'Discharged', 'Gate Out', 'Empty Returned'
        )
    )
);

CREATE TABLE "approval_rounds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "proposal_version_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID NOT NULL,
    CONSTRAINT "approval_rounds_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "approval_decisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "approval_round_id" UUID NOT NULL,
    "proposal_version_id" UUID NOT NULL,
    "applied" BOOLEAN NOT NULL,
    "historical_only" BOOLEAN NOT NULL,
    "retroactive" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "approval_decisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "approval_decisions_round_key" UNIQUE ("approval_round_id"),
    CONSTRAINT "approval_decisions_reason_check" CHECK (char_length(btrim("reason")) > 0)
);

CREATE INDEX "tracking_proposals_original_event_id_idx" ON "tracking_proposals"("original_event_id");
CREATE INDEX "proposal_versions_tracking_proposal_id_idx" ON "proposal_versions"("tracking_proposal_id");
CREATE INDEX "approval_rounds_proposal_version_id_idx" ON "approval_rounds"("proposal_version_id");
CREATE INDEX "tracking_event_review_history_tracking_event_id_idx" ON "tracking_event_review_history"("tracking_event_id");

ALTER TABLE "tracking_event_review_history"
    ADD CONSTRAINT "tracking_event_review_history_event_fkey"
        FOREIGN KEY ("tracking_event_id") REFERENCES "tracking_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "tracking_event_review_history_actor_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tracking_proposals"
    ADD CONSTRAINT "tracking_proposals_event_fkey"
        FOREIGN KEY ("original_event_id") REFERENCES "tracking_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "tracking_proposals_actor_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "proposal_versions"
    ADD CONSTRAINT "proposal_versions_proposal_fkey"
        FOREIGN KEY ("tracking_proposal_id") REFERENCES "tracking_proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "proposal_versions_vessel_fkey"
        FOREIGN KEY ("vessel_id") REFERENCES "vessels"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "proposal_versions_voyage_fkey"
        FOREIGN KEY ("voyage_id") REFERENCES "voyages"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "proposal_versions_actor_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_rounds"
    ADD CONSTRAINT "approval_rounds_version_fkey"
        FOREIGN KEY ("proposal_version_id") REFERENCES "proposal_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_rounds_actor_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_decisions"
    ADD CONSTRAINT "approval_decisions_round_fkey"
        FOREIGN KEY ("approval_round_id") REFERENCES "approval_rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_decisions_version_fkey"
        FOREIGN KEY ("proposal_version_id") REFERENCES "proposal_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "approval_decisions_actor_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION proposal_version_pair() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    voyage_vessel uuid;
BEGIN
    IF NEW.voyage_id IS NOT NULL THEN
        SELECT voyage.vessel_id INTO voyage_vessel FROM voyages AS voyage WHERE voyage.id = NEW.voyage_id;
        IF voyage_vessel IS NULL OR NEW.vessel_id IS DISTINCT FROM voyage_vessel THEN
            RAISE EXCEPTION 'proposal version vessel and voyage do not match' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "proposal_versions_pair"
BEFORE INSERT ON "proposal_versions"
FOR EACH ROW EXECUTE FUNCTION proposal_version_pair();

CREATE FUNCTION approval_round_one_open() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    open_round uuid;
BEGIN
    PERFORM id FROM proposal_versions WHERE id = NEW.proposal_version_id FOR UPDATE;
    SELECT round.id INTO open_round
    FROM approval_rounds AS round
    WHERE round.proposal_version_id = NEW.proposal_version_id
      AND NOT EXISTS (
          SELECT 1 FROM approval_decisions AS decision WHERE decision.approval_round_id = round.id
      );
    IF open_round IS NOT NULL THEN
        RAISE EXCEPTION 'approval round is already open' USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "approval_rounds_one_open"
BEFORE INSERT ON "approval_rounds"
FOR EACH ROW EXECUTE FUNCTION approval_round_one_open();

CREATE FUNCTION approval_decision_version_match() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    round_version uuid;
BEGIN
    SELECT round.proposal_version_id INTO round_version
    FROM approval_rounds AS round WHERE round.id = NEW.approval_round_id;
    IF round_version IS DISTINCT FROM NEW.proposal_version_id THEN
        RAISE EXCEPTION 'decision version must match the round' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "approval_decisions_version_match"
BEFORE INSERT ON "approval_decisions"
FOR EACH ROW EXECUTE FUNCTION approval_decision_version_match();

CREATE TRIGGER "tracking_event_review_history_append_only"
BEFORE UPDATE OR DELETE ON "tracking_event_review_history"
FOR EACH ROW EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "tracking_event_review_history_no_truncate"
BEFORE TRUNCATE ON "tracking_event_review_history"
FOR EACH STATEMENT EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "proposal_versions_append_only"
BEFORE UPDATE OR DELETE ON "proposal_versions"
FOR EACH ROW EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "proposal_versions_no_truncate"
BEFORE TRUNCATE ON "proposal_versions"
FOR EACH STATEMENT EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "approval_rounds_append_only"
BEFORE UPDATE OR DELETE ON "approval_rounds"
FOR EACH ROW EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "approval_rounds_no_truncate"
BEFORE TRUNCATE ON "approval_rounds"
FOR EACH STATEMENT EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "approval_decisions_append_only"
BEFORE UPDATE OR DELETE ON "approval_decisions"
FOR EACH ROW EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "approval_decisions_no_truncate"
BEFORE TRUNCATE ON "approval_decisions"
FOR EACH STATEMENT EXECUTE FUNCTION tracking_row_append_only();

GRANT SELECT, INSERT ON TABLE
    "tracking_event_review_history", "tracking_proposals", "proposal_versions", "approval_rounds", "approval_decisions"
    TO "act_runtime";
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE
    "tracking_event_review_history", "proposal_versions", "approval_rounds", "approval_decisions"
    FROM "act_runtime";
GRANT UPDATE ("proposal_status") ON TABLE "tracking_proposals" TO "act_runtime";
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE "tracking_proposals" FROM "act_runtime";

ALTER TABLE "container_tracking_states"
    ADD COLUMN "current_decision_id" UUID,
    ADD COLUMN "current_event_occurred_at" TIMESTAMPTZ(3),
    ADD COLUMN "manual_corrected_at" TIMESTAMPTZ(3);
ALTER TABLE "container_tracking_states"
    ADD CONSTRAINT "container_tracking_states_current_decision_id_fkey"
        FOREIGN KEY ("current_decision_id") REFERENCES "approval_decisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "tracking_notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "channel" TEXT NOT NULL,
    "situation" TEXT NOT NULL,
    "recipient_user_id" UUID NOT NULL,
    "freight_booking_id" UUID,
    "container_id" UUID,
    "transaction_id" UUID,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(3),
    CONSTRAINT "tracking_notifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tracking_notifications_channel_check" CHECK ("channel" IN ('in_app', 'email')),
    CONSTRAINT "tracking_notifications_situation_check" CHECK (
        "situation" IN ('eta_change', 'delay_alert', 'tracking_fields_changed')
    ),
    CONSTRAINT "tracking_notifications_delivery_key" UNIQUE ("transaction_id", "situation", "recipient_user_id", "channel")
);
CREATE INDEX "tracking_notifications_recipient_idx" ON "tracking_notifications"("recipient_user_id", "created_at");
ALTER TABLE "tracking_notifications"
    ADD CONSTRAINT "tracking_notifications_recipient_fkey"
        FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "tracking_notifications_container_fkey"
        FOREIGN KEY ("container_id") REFERENCES "containers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION tracking_notifications_read_at_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
        OR NEW.channel IS DISTINCT FROM OLD.channel
        OR NEW.situation IS DISTINCT FROM OLD.situation
        OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
        OR NEW.freight_booking_id IS DISTINCT FROM OLD.freight_booking_id
        OR NEW.container_id IS DISTINCT FROM OLD.container_id
        OR NEW.transaction_id IS DISTINCT FROM OLD.transaction_id
        OR NEW.payload IS DISTINCT FROM OLD.payload
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'tracking notifications may update read_at only';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "tracking_notifications_read_at_only"
BEFORE UPDATE ON "tracking_notifications"
FOR EACH ROW EXECUTE FUNCTION tracking_notifications_read_at_only();
CREATE TRIGGER "tracking_notifications_no_delete"
BEFORE DELETE ON "tracking_notifications"
FOR EACH ROW EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "tracking_notifications_no_truncate"
BEFORE TRUNCATE ON "tracking_notifications"
FOR EACH STATEMENT EXECUTE FUNCTION tracking_row_append_only();

CREATE TABLE "tracking_email_deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tracking_notification_id" UUID NOT NULL,
    "state" TEXT NOT NULL,
    "attempted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error_text" TEXT,
    CONSTRAINT "tracking_email_deliveries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tracking_email_deliveries_notification_key" UNIQUE ("tracking_notification_id"),
    CONSTRAINT "tracking_email_deliveries_state_check" CHECK ("state" IN ('sent', 'failed'))
);
ALTER TABLE "tracking_email_deliveries"
    ADD CONSTRAINT "tracking_email_deliveries_notification_fkey"
        FOREIGN KEY ("tracking_notification_id") REFERENCES "tracking_notifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "tracking_email_deliveries_append_only"
BEFORE UPDATE OR DELETE ON "tracking_email_deliveries"
FOR EACH ROW EXECUTE FUNCTION tracking_row_append_only();
CREATE TRIGGER "tracking_email_deliveries_no_truncate"
BEFORE TRUNCATE ON "tracking_email_deliveries"
FOR EACH STATEMENT EXECUTE FUNCTION tracking_row_append_only();

CREATE TABLE "tracking_email_settings" (
    "situation" TEXT NOT NULL,
    "email_enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tracking_email_settings_pkey" PRIMARY KEY ("situation"),
    CONSTRAINT "tracking_email_settings_situation_check" CHECK (
        "situation" IN ('eta_change', 'delay_alert', 'tracking_fields_changed')
    )
);

GRANT SELECT, INSERT, UPDATE ("read_at") ON TABLE "tracking_notifications" TO "act_runtime";
GRANT SELECT, INSERT ON TABLE "tracking_email_deliveries" TO "act_runtime";
GRANT SELECT, INSERT, UPDATE ON TABLE "tracking_email_settings" TO "act_runtime";
REVOKE DELETE, TRUNCATE ON TABLE "tracking_notifications", "tracking_email_deliveries", "tracking_email_settings" FROM "act_runtime";

CREATE FUNCTION delete_expired_notification_history() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    removed integer;
BEGIN
    ALTER TABLE tracking_email_deliveries DISABLE TRIGGER "tracking_email_deliveries_append_only";
    ALTER TABLE tracking_email_deliveries DISABLE TRIGGER "tracking_email_deliveries_no_truncate";
    ALTER TABLE tracking_notifications DISABLE TRIGGER "tracking_notifications_no_delete";
    ALTER TABLE tracking_notifications DISABLE TRIGGER "tracking_notifications_no_truncate";
    BEGIN
        DELETE FROM tracking_email_deliveries AS delivery
        USING tracking_notifications AS notice
        WHERE delivery.tracking_notification_id = notice.id
          AND notice.created_at < clock_timestamp() - interval '30 days';
        DELETE FROM tracking_notifications
        WHERE created_at < clock_timestamp() - interval '30 days';
        GET DIAGNOSTICS removed = ROW_COUNT;
        ALTER TABLE tracking_notifications ENABLE TRIGGER "tracking_notifications_no_delete";
        ALTER TABLE tracking_notifications ENABLE TRIGGER "tracking_notifications_no_truncate";
        ALTER TABLE tracking_email_deliveries ENABLE TRIGGER "tracking_email_deliveries_append_only";
        ALTER TABLE tracking_email_deliveries ENABLE TRIGGER "tracking_email_deliveries_no_truncate";
        RETURN removed;
    EXCEPTION WHEN OTHERS THEN
        ALTER TABLE tracking_notifications ENABLE TRIGGER "tracking_notifications_no_delete";
        ALTER TABLE tracking_notifications ENABLE TRIGGER "tracking_notifications_no_truncate";
        ALTER TABLE tracking_email_deliveries ENABLE TRIGGER "tracking_email_deliveries_append_only";
        ALTER TABLE tracking_email_deliveries ENABLE TRIGGER "tracking_email_deliveries_no_truncate";
        RAISE;
    END;
END;
$$;
REVOKE ALL ON FUNCTION delete_expired_notification_history() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION delete_expired_notification_history() TO "act_runtime";

CREATE TABLE "worker_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "lease_token" UUID,
    "locked_by" TEXT,
    "locked_until" TIMESTAMPTZ(3),
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    CONSTRAINT "worker_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "worker_jobs_identity_key" UNIQUE ("job_type", "idempotency_key"),
    CONSTRAINT "worker_jobs_state_check" CHECK ("state" IN ('pending', 'leased', 'failed', 'completed'))
);
GRANT SELECT, INSERT, UPDATE ON TABLE "worker_jobs" TO "act_runtime";
REVOKE DELETE, TRUNCATE ON TABLE "worker_jobs" FROM "act_runtime";

CREATE TABLE "bulk_approval_receipts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    CONSTRAINT "bulk_approval_receipts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bulk_approval_receipts_user_key" UNIQUE ("user_id", "idempotency_key"),
    CONSTRAINT "bulk_approval_receipts_fingerprint_check" CHECK (char_length("fingerprint") = 64),
    CONSTRAINT "bulk_approval_receipts_expiry_check" CHECK (
        ("expires_at" IS NULL AND "completed_at" IS NULL)
        OR "expires_at" = "completed_at" + interval '24 hours'
    )
);
ALTER TABLE "bulk_approval_receipts"
    ADD CONSTRAINT "bulk_approval_receipts_user_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "bulk_approval_results" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "receipt_id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "outcome" TEXT NOT NULL,
    "decision_id" UUID,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bulk_approval_results_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bulk_approval_results_receipt_proposal_key" UNIQUE ("receipt_id", "proposal_id"),
    CONSTRAINT "bulk_approval_results_outcome_check" CHECK ("outcome" IN ('success', 'failed', 'skipped')),
    CONSTRAINT "bulk_approval_results_decision_check" CHECK (
        ("outcome" = 'success' AND "decision_id" IS NOT NULL) OR ("outcome" <> 'success')
    )
);
ALTER TABLE "bulk_approval_results"
    ADD CONSTRAINT "bulk_approval_results_receipt_fkey"
        FOREIGN KEY ("receipt_id") REFERENCES "bulk_approval_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "bulk_approval_results_proposal_fkey"
        FOREIGN KEY ("proposal_id") REFERENCES "tracking_proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "bulk_approval_results_decision_fkey"
        FOREIGN KEY ("decision_id") REFERENCES "approval_decisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "bulk_approval_results_actor_fkey"
        FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT ON TABLE "bulk_approval_receipts", "bulk_approval_results" TO "act_runtime";
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "bulk_approval_receipts", "bulk_approval_results" FROM "act_runtime";

CREATE FUNCTION mark_bulk_receipt_complete(target_receipt uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    unfinished integer;
    finished_at timestamptz;
BEGIN
    PERFORM id FROM bulk_approval_receipts WHERE id = target_receipt FOR UPDATE;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    IF (SELECT completed_at FROM bulk_approval_receipts WHERE id = target_receipt) IS NOT NULL THEN
        RETURN;
    END IF;
    SELECT count(*) INTO unfinished
    FROM worker_jobs AS job
    WHERE job.job_type = 'bulk_proposal_approval'
      AND job.payload->>'receiptId' = target_receipt::text
      AND NOT EXISTS (
          SELECT 1 FROM bulk_approval_results AS result
          WHERE result.receipt_id = target_receipt
            AND result.proposal_id = (job.payload->>'proposalId')::uuid
      );
    IF unfinished > 0 THEN
        RETURN;
    END IF;
    finished_at := clock_timestamp();
    UPDATE bulk_approval_receipts
    SET completed_at = finished_at,
        expires_at = finished_at + interval '24 hours'
    WHERE id = target_receipt
      AND completed_at IS NULL;
END;
$$;

CREATE FUNCTION delete_expired_bulk_receipts() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    target record;
    removed integer := 0;
    leased integer;
BEGIN
    FOR target IN
        SELECT id FROM bulk_approval_receipts
        WHERE expires_at IS NOT NULL AND expires_at < clock_timestamp()
        FOR UPDATE
    LOOP
        PERFORM id FROM worker_jobs
        WHERE job_type = 'bulk_proposal_approval'
          AND payload->>'receiptId' = target.id::text
        FOR UPDATE;
        SELECT count(*) INTO leased
        FROM worker_jobs
        WHERE job_type = 'bulk_proposal_approval'
          AND payload->>'receiptId' = target.id::text
          AND locked_until IS NOT NULL
          AND locked_until >= clock_timestamp();
        IF leased > 0 THEN
            CONTINUE;
        END IF;
        DELETE FROM bulk_approval_results WHERE receipt_id = target.id;
        DELETE FROM worker_jobs
        WHERE job_type = 'bulk_proposal_approval'
          AND payload->>'receiptId' = target.id::text;
        DELETE FROM bulk_approval_receipts WHERE id = target.id;
        removed := removed + 1;
    END LOOP;
    RETURN removed;
END;
$$;
REVOKE ALL ON FUNCTION mark_bulk_receipt_complete(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION delete_expired_bulk_receipts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mark_bulk_receipt_complete(uuid) TO "act_runtime";
GRANT EXECUTE ON FUNCTION delete_expired_bulk_receipts() TO "act_runtime";

ALTER TABLE "idempotency_records" DROP CONSTRAINT "idempotency_records_operation_check";
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_operation_check" CHECK (
  operation IN (
    'reserve', 'confirm', 'release', 'spare_booking_cancel', 'actual_booking_cancel',
    'actual_booking_link', 'actual_booking_update', 'actual_booking_reduce', 'voyage_replacement',
    'freight_booking_create', 'freight_booking_update', 'freight_booking_cancel', 'doc_task_update',
    'cutoff_create', 'cutoff_update', 'cutoff_delete', 'tracking_event_create', 'tracking_manual_update',
    'tracking_proposal_approve', 'tracking_proposal_reject', 'tracking_proposal_correct',
    'tracking_event_reprocess', 'tracking_email_settings_update'
  )
);

INSERT INTO "permissions" ("id", "key", "resource", "action")
SELECT '20000000-0000-4000-8000-000000000048'::uuid, 'tracking.approval.manage', 'tracking.approval', 'manage'
WHERE NOT EXISTS (
    SELECT 1 FROM "permissions"
    WHERE "id" = '20000000-0000-4000-8000-000000000048'::uuid
       OR "key" = 'tracking.approval.manage'
);
INSERT INTO "role_permissions" ("role_id", "permission_id", "effect")
SELECT target.role_id, '20000000-0000-4000-8000-000000000048'::uuid, 'manage'::"permission_effect"
FROM (
    VALUES
        ('10000000-0000-4000-8000-000000000002'::uuid),
        ('10000000-0000-4000-8000-000000000003'::uuid),
        ('10000000-0000-4000-8000-000000000004'::uuid)
) AS target(role_id)
WHERE NOT EXISTS (
    SELECT 1 FROM "role_permissions" AS grant_row
    WHERE grant_row."role_id" = target.role_id
      AND grant_row."permission_id" = '20000000-0000-4000-8000-000000000048'::uuid
);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "permissions"
        WHERE ("id" = '20000000-0000-4000-8000-000000000048'::uuid OR "key" = 'tracking.approval.manage')
          AND ("id" <> '20000000-0000-4000-8000-000000000048'::uuid
            OR "key" <> 'tracking.approval.manage'
            OR "resource" <> 'tracking.approval'
            OR "action" <> 'manage')
    ) THEN
        RAISE EXCEPTION 'tracking.approval.manage permission row does not match the approved definition'
            USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "role_permissions"
        WHERE "permission_id" = '20000000-0000-4000-8000-000000000048'::uuid
          AND "role_id" = '10000000-0000-4000-8000-000000000001'::uuid
    ) THEN
        RAISE EXCEPTION 'tracking.approval.manage must not grant SUPER_ADMIN'
            USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "role_permissions"
        WHERE "permission_id" = '20000000-0000-4000-8000-000000000048'::uuid
          AND "role_id" IN (
              '10000000-0000-4000-8000-000000000002'::uuid,
              '10000000-0000-4000-8000-000000000003'::uuid,
              '10000000-0000-4000-8000-000000000004'::uuid
          )
          AND "effect" <> 'manage'
    ) THEN
        RAISE EXCEPTION 'tracking.approval.manage grant has an unexpected effect'
            USING ERRCODE = '23514';
    END IF;
END $$;
