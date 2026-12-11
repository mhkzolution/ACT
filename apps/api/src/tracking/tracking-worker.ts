import type pg from "pg";
import { CommandFailure, isPgError } from "../spare-space/idempotency";
import {
  approveProposal,
  classifyPayload,
  insertProposalVersion,
  reconcileDelay,
  resolveSnapshot,
} from "./tracking-approval";
import { recordUnconfiguredEmailDelivery } from "./tracking-email-delivery";

const ARM_SQL = `
WITH raw AS MATERIALIZED (
  SELECT locked_until, clock_timestamp() AS calc_at
  FROM worker_jobs
  WHERE id = $1::uuid
    AND lease_token = $2::uuid
  FOR UPDATE
),
calc AS MATERIALIZED (
  SELECT locked_until,
         floor(extract(epoch FROM (locked_until - calc_at)) * 1000)::bigint - 1 AS ms
  FROM raw
),
applied AS MATERIALIZED (
  SELECT set_config('transaction_timeout', calc.ms::text, true) AS applied,
         calc.ms,
         calc.locked_until
  FROM calc
  WHERE calc.ms >= 1
),
checked AS MATERIALIZED (
  SELECT applied.applied,
         applied.locked_until > clock_timestamp() + (applied.ms * interval '1 millisecond') AS inside
  FROM applied
)
SELECT CASE
         WHEN checked.inside THEN checked.applied
         ELSE pg_catalog.div(1, CASE WHEN checked.inside THEN 1 ELSE 0 END)::text
       END
FROM (SELECT 1) AS anchor
LEFT JOIN checked ON true
`;

type JobRow = {
  id: string;
  jobType: string;
  payload: Record<string, unknown>;
  leaseToken: string;
};

const TERMINAL = new Set(["Processed", "Needs Review", "Unmatched"]);

export async function runTrackingWorkerOnce(pool: pg.Pool, limit = 25): Promise<number> {
  await ensureSchedules(pool);
  let processed = 0;
  for (let index = 0; index < limit; index += 1) {
    const job = await claim(pool);
    if (!job) {
      break;
    }
    await dispatch(pool, job);
    processed += 1;
  }
  return processed;
}

async function ensureSchedules(pool: pg.Pool): Promise<void> {
  await pool.query(
    `INSERT INTO worker_jobs (job_type, payload, idempotency_key, state)
     VALUES
       ('delay_reconciliation', '{}'::jsonb, (floor(extract(epoch FROM clock_timestamp()) / 300))::bigint::text, 'pending'),
       ('bulk_receipt_cleanup', '{}'::jsonb, (floor(extract(epoch FROM clock_timestamp()) / 86400))::bigint::text, 'pending'),
       ('notification_retention', '{}'::jsonb, (floor(extract(epoch FROM clock_timestamp()) / 86400))::bigint::text, 'pending')
     ON CONFLICT (job_type, idempotency_key) DO NOTHING`,
  );
}

async function claim(pool: pg.Pool): Promise<JobRow | undefined> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE worker_jobs
       SET state = 'failed', last_error = 'max claims'
       WHERE job_type <> 'bulk_proposal_approval'
         AND state IN ('pending', 'leased')
         AND attempt_count >= 5
         AND (locked_until IS NULL OR locked_until < clock_timestamp())`,
    );
    const claimed = await client.query<JobRow>(
      `UPDATE worker_jobs
       SET state = 'leased',
           lease_token = gen_random_uuid(),
           locked_until = clock_timestamp() + interval '60 seconds',
           attempt_count = attempt_count + 1,
           locked_by = 'tracking-worker'
       WHERE id = (
         SELECT id FROM worker_jobs
         WHERE next_attempt_at <= clock_timestamp()
           AND (locked_until IS NULL OR locked_until < clock_timestamp())
           AND state IN ('pending', 'leased')
           AND (job_type = 'bulk_proposal_approval' OR attempt_count < 5)
         ORDER BY next_attempt_at, id
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       RETURNING id, job_type AS "jobType", payload, lease_token AS "leaseToken"`,
    );
    await client.query("COMMIT");
    return claimed.rows[0];
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function dispatchTrackingJob(pool: pg.Pool, job: JobRow): Promise<void> {
  await dispatch(pool, job);
}

async function dispatch(pool: pg.Pool, job: JobRow): Promise<void> {
  if (job.jobType === "tracking_event_validate") {
    await validateEvent(pool, String(job.payload.eventId ?? ""));
    await finish(pool, job);
    return;
  }
  if (job.jobType === "bulk_proposal_approval") {
    await approveBulkItem(pool, job);
    return;
  }
  if (job.jobType === "tracking_email_send") {
    await sendEmail(pool, job);
    return;
  }
  if (job.jobType === "delay_reconciliation") {
    await sweepDelay(pool);
    await finish(pool, job);
    return;
  }
  if (job.jobType === "bulk_receipt_cleanup") {
    await pool.query(`SELECT delete_expired_bulk_receipts()`);
    await finish(pool, job);
    return;
  }
  if (job.jobType === "notification_retention") {
    await pool.query(`SELECT delete_expired_notification_history()`);
    await finish(pool, job);
  }
}

async function validateEvent(pool: pg.Pool, eventId: string): Promise<void> {
  if (!eventId) {
    return;
  }
  const preparation = await pool.connect();
  try {
    await preparation.query("BEGIN");
    const event = await preparation.query<{ processingStatus: string }>(
      `SELECT processing_status AS "processingStatus" FROM tracking_events WHERE id = $1::uuid FOR UPDATE`,
      [eventId],
    );
    const status = event.rows[0]?.processingStatus;
    if (!status || TERMINAL.has(status)) {
      await preparation.query("COMMIT");
      return;
    }
    if (status === "Received") {
      await preparation.query(
        `UPDATE tracking_events SET processing_status = 'Validating' WHERE id = $1::uuid`,
        [eventId],
      );
    }
    await preparation.query("COMMIT");
  } catch (error) {
    await preparation.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    preparation.release();
  }

  const outcome = await pool.connect();
  try {
    await outcome.query("BEGIN");
    const event = await outcome.query<{
      id: string;
      processingStatus: string;
      payload: unknown;
      actorUserId: string;
    }>(
      `SELECT id, processing_status AS "processingStatus", payload, actor_user_id AS "actorUserId"
       FROM tracking_events WHERE id = $1::uuid FOR UPDATE`,
      [eventId],
    );
    const row = event.rows[0];
    if (!row || TERMINAL.has(row.processingStatus)) {
      await outcome.query("COMMIT");
      return;
    }
    const classified = classifyPayload(row.payload);
    if (classified === "completed") {
      await outcome.query(
        `INSERT INTO tracking_event_review_history (tracking_event_id, reason_code, reason, actor_user_id)
         SELECT $1::uuid, 'completed_status_out_of_scope', 'Completed status is outside the proposal snapshot', $2::uuid
         WHERE NOT EXISTS (
           SELECT 1 FROM tracking_event_review_history
           WHERE tracking_event_id = $1::uuid AND reason_code = 'completed_status_out_of_scope'
         )`,
        [eventId, row.actorUserId],
      );
      await outcome.query(
        `UPDATE tracking_events SET processing_status = 'Needs Review' WHERE id = $1::uuid`,
        [eventId],
      );
    } else if (classified === "unmatched") {
      await outcome.query(`UPDATE tracking_events SET processing_status = 'Unmatched' WHERE id = $1::uuid`, [eventId]);
    } else {
      try {
        const snapshot = await resolveSnapshot(outcome, classified);
        const proposal = await outcome.query<{ id: string }>(
          `INSERT INTO tracking_proposals (original_event_id, proposal_status, actor_user_id)
           VALUES ($1::uuid, 'Pending', $2::uuid) RETURNING id`,
          [eventId, row.actorUserId],
        );
        const proposalId = proposal.rows[0]?.id;
        if (!proposalId) {
          throw new Error("proposal was not inserted");
        }
        await insertProposalVersion(outcome, { proposalId, actorUserId: row.actorUserId, snapshot });
        await outcome.query(`UPDATE tracking_events SET processing_status = 'Processed' WHERE id = $1::uuid`, [eventId]);
      } catch (error) {
        if (!(error instanceof CommandFailure)) {
          throw error;
        }
        await outcome.query(`UPDATE tracking_events SET processing_status = 'Unmatched' WHERE id = $1::uuid`, [eventId]);
      }
    }
    await outcome.query("COMMIT");
  } catch (error) {
    await outcome.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    outcome.release();
  }
}

async function approveBulkItem(pool: pg.Pool, job: JobRow): Promise<void> {
  const payload = job.payload;
  const receiptId = String(payload.receiptId ?? "");
  const proposalId = String(payload.proposalId ?? "");
  const proposalVersionId = String(payload.proposalVersionId ?? "");
  const version = Number(payload.version);
  const reason = String(payload.reason ?? "");
  const client = await pool.connect();
  let released = false;
  const release = (destroy = false): void => {
    if (released) {
      return;
    }
    released = true;
    client.release(destroy);
  };
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = 0`);
    await client.query(`SET LOCAL idle_in_transaction_session_timeout = 0`);
    await client.query(`SET LOCAL lock_timeout = '2s'`);
    const owned = await client.query(
      `SELECT id FROM worker_jobs WHERE id = $1::uuid AND lease_token = $2::uuid FOR UPDATE`,
      [job.id, job.leaseToken],
    );
    if (owned.rows.length === 0) {
      await client.query("ROLLBACK");
      return;
    }
    await client.query(ARM_SQL, [job.id, job.leaseToken]);
    await client.query(`SET LOCAL lock_timeout = '0'`);
    const actor = await client.query<{ userId: string }>(
      `SELECT user_id AS "userId" FROM bulk_approval_receipts WHERE id = $1::uuid`,
      [receiptId],
    );
    const actorUserId = actor.rows[0]?.userId;
    if (!actorUserId) {
      await client.query("ROLLBACK");
      return;
    }
    const existing = await client.query<{ outcome: string }>(
      `SELECT outcome FROM bulk_approval_results WHERE receipt_id = $1::uuid AND proposal_id = $2::uuid`,
      [receiptId, proposalId],
    );
    if (existing.rows[0]) {
      await finishOn(client, job);
      await client.query("COMMIT");
      return;
    }
    const decision = await approveProposal(client, actorUserId, proposalId, { proposalVersionId, version, reason }, { bulk: true });
    if ("skipped" in decision) {
      await insertResult(client, receiptId, proposalId, "skipped", null, actorUserId);
    } else {
      await insertResult(client, receiptId, proposalId, "success", decision.decisionId, actorUserId);
    }
    await client.query(`SELECT mark_bulk_receipt_complete($1::uuid)`, [receiptId]);
    await finishOn(client, job);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (lostOrTransient(error)) {
      release(true);
      return;
    }
    if (error instanceof CommandFailure) {
      release();
      await recordFailed(pool, job, receiptId, proposalId);
      return;
    }
    release(true);
    throw error;
  } finally {
    release();
  }
}

async function recordFailed(pool: pg.Pool, job: JobRow, receiptId: string, proposalId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const owned = await client.query(
      `SELECT id FROM worker_jobs WHERE id = $1::uuid AND lease_token = $2::uuid FOR UPDATE`,
      [job.id, job.leaseToken],
    );
    if (owned.rows.length === 0) {
      await client.query("ROLLBACK");
      return;
    }
    const actor = await client.query<{ userId: string }>(
      `SELECT user_id AS "userId" FROM bulk_approval_receipts WHERE id = $1::uuid`,
      [receiptId],
    );
    const existing = await client.query(
      `SELECT id FROM bulk_approval_results WHERE receipt_id = $1::uuid AND proposal_id = $2::uuid`,
      [receiptId, proposalId],
    );
    if (existing.rows.length === 0 && actor.rows[0]) {
      await insertResult(client, receiptId, proposalId, "failed", null, actor.rows[0].userId);
      await client.query(`SELECT mark_bulk_receipt_complete($1::uuid)`, [receiptId]);
    }
    await finishOn(client, job);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (!lostOrTransient(error)) {
      throw error;
    }
  } finally {
    client.release();
  }
}

async function sendEmail(pool: pg.Pool, job: JobRow): Promise<void> {
  const notificationId = String(job.payload.notificationId ?? "");
  const existing = await pool.query(
    `SELECT state FROM tracking_email_deliveries WHERE tracking_notification_id = $1::uuid`,
    [notificationId],
  );
  if (existing.rows[0]) {
    await finish(pool, job);
    return;
  }
  const delivery = recordUnconfiguredEmailDelivery();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const owned = await client.query(
      `SELECT id FROM worker_jobs WHERE id = $1::uuid AND lease_token = $2::uuid FOR UPDATE`,
      [job.id, job.leaseToken],
    );
    if (owned.rows.length === 0) {
      await client.query("ROLLBACK");
      return;
    }
    const again = await client.query(
      `SELECT state FROM tracking_email_deliveries WHERE tracking_notification_id = $1::uuid`,
      [notificationId],
    );
    if (!again.rows[0]) {
      await client.query(
        `INSERT INTO tracking_email_deliveries (tracking_notification_id, state, error_text)
         VALUES ($1::uuid, $2, $3)`,
        [notificationId, delivery.state, delivery.errorText],
      );
    }
    await finishOn(client, job);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function sweepDelay(pool: pg.Pool): Promise<void> {
  const rows = await pool.query<{ containerId: string }>(
    `SELECT container_id AS "containerId"
     FROM container_tracking_states
     WHERE (
       eta IS NOT NULL
       AND now() >= eta + interval '24 hours'
       AND tracking_status IS DISTINCT FROM 'Arrived'
       AND tracking_status IS DISTINCT FROM 'Completed'
       AND delay_since IS NULL
     ) OR (
       delay_since IS NOT NULL
       AND NOT (
         eta IS NOT NULL
         AND now() >= eta + interval '24 hours'
         AND tracking_status IS DISTINCT FROM 'Arrived'
         AND tracking_status IS DISTINCT FROM 'Completed'
       )
     )
     ORDER BY container_id`,
  );
  for (const row of rows.rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await reconcileDelay(client, row.containerId);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

async function finish(pool: pg.Pool, job: JobRow): Promise<void> {
  await pool.query(
    `UPDATE worker_jobs
     SET state = 'completed', completed_at = clock_timestamp()
     WHERE id = $1::uuid AND lease_token = $2::uuid`,
    [job.id, job.leaseToken],
  );
}

async function finishOn(client: pg.PoolClient, job: JobRow): Promise<void> {
  await client.query(
    `UPDATE worker_jobs
     SET state = 'completed', completed_at = clock_timestamp()
     WHERE id = $1::uuid AND lease_token = $2::uuid`,
    [job.id, job.leaseToken],
  );
}

async function insertResult(
  client: pg.PoolClient,
  receiptId: string,
  proposalId: string,
  outcome: "success" | "failed" | "skipped",
  decisionId: string | null,
  actorUserId: string,
): Promise<void> {
  await client.query(
    `INSERT INTO bulk_approval_results (receipt_id, proposal_id, outcome, decision_id, actor_user_id)
     VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid)`,
    [receiptId, proposalId, outcome, decisionId, actorUserId],
  );
}

function lostOrTransient(error: unknown): boolean {
  return isPgError(error, "55P03")
    || isPgError(error, "22012")
    || isPgError(error, "25P04")
    || isPgError(error, "25P03")
    || isPgError(error, "40001")
    || isPgError(error, "40P01");
}
