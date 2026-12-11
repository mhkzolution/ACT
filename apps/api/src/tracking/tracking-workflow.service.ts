import { ConflictException, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import {
  CommandFailure,
  commandFailure,
  commandHttpException,
  isPgError,
  withIdempotency,
} from "../spare-space/idempotency";
import { approveProposal, correctedProposal, rejectProposal, reprocessEvent, resolveSnapshot } from "./tracking-approval";
import { TRACKING_SITUATIONS } from "./tracking-effects";
import { runTrackingWorkerOnce } from "./tracking-worker";
import {
  approveFingerprint,
  bulkFingerprint,
  correctedFingerprint,
  emailSettingFingerprint,
  rejectFingerprint,
  reprocessFingerprint,
  type ApproveInput,
  type BulkApproveInput,
  type CorrectedProposalInput,
  type EmailSettingInput,
  type RejectInput,
} from "./tracking-workflow.rules";

const INVALID = { statusCode: 400, message: "Invalid request" };
const REUSED = { statusCode: 409, message: "Idempotency key was reused with a different request" };

@Injectable()
export class TrackingWorkflowService implements OnModuleInit, OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 4 });
  private timer: NodeJS.Timeout | undefined;

  onModuleInit(): void {
    if (process.env.TRACKING_WORKER !== "1") {
      return;
    }
    this.timer = setInterval(() => {
      void runTrackingWorkerOnce(this.pool).catch(() => undefined);
    }, 5_000);
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
    }
    await this.pool.end();
  }

  approve(actorUserId: string, proposalId: string, key: string, input: ApproveInput) {
    return this.command(() => withIdempotency(this.pool, {
      userId: actorUserId,
      operation: "tracking_proposal_approve",
      key,
      resourceId: proposalId,
      fingerprint: approveFingerprint({ userId: actorUserId, proposalId, body: input }),
    }, (client) => approveProposal(client, actorUserId, proposalId, input)));
  }

  reject(actorUserId: string, proposalId: string, key: string, input: RejectInput) {
    return this.command(() => withIdempotency(this.pool, {
      userId: actorUserId,
      operation: "tracking_proposal_reject",
      key,
      resourceId: proposalId,
      fingerprint: rejectFingerprint({ userId: actorUserId, proposalId, body: input }),
    }, (client) => rejectProposal(client, actorUserId, proposalId, input.reason)));
  }

  async bulkApprove(actorUserId: string, key: string, input: BulkApproveInput): Promise<{ receiptId: string }> {
    const fingerprint = bulkFingerprint({ userId: actorUserId, body: input });
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query<{ id: string; fingerprint: string }>(
        `SELECT id, fingerprint FROM bulk_approval_receipts
         WHERE user_id = $1::uuid AND idempotency_key = $2`,
        [actorUserId, key],
      );
      const receipt = existing.rows[0];
      if (receipt) {
        await client.query("COMMIT");
        if (receipt.fingerprint !== fingerprint) {
          throw new ConflictException(REUSED);
        }
        return { receiptId: receipt.id };
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO bulk_approval_receipts (user_id, idempotency_key, fingerprint)
         VALUES ($1::uuid, $2, $3) RETURNING id`,
        [actorUserId, key, fingerprint],
      );
      const receiptId = inserted.rows[0]?.id;
      if (!receiptId) {
        throw commandFailure(INVALID);
      }
      for (const item of input.items) {
        await client.query(
          `INSERT INTO worker_jobs (job_type, payload, idempotency_key, state)
           VALUES ('bulk_proposal_approval', $1::jsonb, $2, 'pending')`,
          [JSON.stringify({
            receiptId,
            proposalId: item.proposalId.toLowerCase(),
            proposalVersionId: item.proposalVersionId.toLowerCase(),
            version: item.version,
            reason: item.reason.trim(),
          }), `${receiptId}:${item.proposalId.toLowerCase()}`],
        );
      }
      await client.query("COMMIT");
      return { receiptId };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (error instanceof ConflictException) {
        throw error;
      }
      if (isPgError(error, "23505")) {
        const again = await this.pool.query<{ id: string; fingerprint: string }>(
          `SELECT id, fingerprint FROM bulk_approval_receipts
           WHERE user_id = $1::uuid AND idempotency_key = $2`,
          [actorUserId, key],
        );
        const stored = again.rows[0];
        if (!stored) {
          throw error;
        }
        if (stored.fingerprint !== fingerprint) {
          throw new ConflictException(REUSED);
        }
        return { receiptId: stored.id };
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async bulkReceipt(actorUserId: string, receiptId: string) {
    const receipt = await this.pool.query<{ id: string; completedAt: Date | null }>(
      `SELECT id, completed_at AS "completedAt"
       FROM bulk_approval_receipts
       WHERE id = $1::uuid AND user_id = $2::uuid`,
      [receiptId, actorUserId],
    );
    const row = receipt.rows[0];
    if (!row) {
      throw commandHttpException(commandFailure({ statusCode: 404, message: "Bulk receipt not found" }));
    }
    const items = await this.pool.query<{ proposalId: string; outcome: string | null; decisionId: string | null }>(
      `SELECT job.payload->>'proposalId' AS "proposalId",
              result.outcome,
              result.decision_id AS "decisionId"
       FROM worker_jobs AS job
       LEFT JOIN bulk_approval_results AS result
         ON result.receipt_id = $1::uuid
        AND result.proposal_id = (job.payload->>'proposalId')::uuid
       WHERE job.job_type = 'bulk_proposal_approval'
         AND job.payload->>'receiptId' = $2
       ORDER BY job.created_at, job.id`,
      [receiptId, receiptId],
    );
    return {
      receiptId: row.id,
      completed: row.completedAt !== null,
      items: items.rows.map((item) => ({
        proposalId: item.proposalId,
        outcome: item.outcome,
        decisionId: item.decisionId,
      })),
    };
  }

  correct(actorUserId: string, eventId: string, key: string, input: CorrectedProposalInput) {
    return this.command(() => withIdempotency(this.pool, {
      userId: actorUserId,
      operation: "tracking_proposal_correct",
      key,
      resourceId: eventId,
      fingerprint: correctedFingerprint({ userId: actorUserId, eventId, body: input }),
    }, async (client) => {
      const snapshot = await resolveSnapshot(client, input);
      return correctedProposal(client, actorUserId, eventId, snapshot);
    }));
  }

  reprocess(actorUserId: string, eventId: string, key: string) {
    return this.command(() => withIdempotency(this.pool, {
      userId: actorUserId,
      operation: "tracking_event_reprocess",
      key,
      resourceId: eventId,
      fingerprint: reprocessFingerprint({ userId: actorUserId, eventId }),
    }, (client) => reprocessEvent(client, eventId)));
  }

  async emailSettings(): Promise<{ situation: string; emailEnabled: boolean }[]> {
    const rows = await this.pool.query<{ situation: string; emailEnabled: boolean }>(
      `SELECT situation, email_enabled AS "emailEnabled" FROM tracking_email_settings`,
    );
    const enabled = new Map(rows.rows.map((row) => [row.situation, row.emailEnabled]));
    return TRACKING_SITUATIONS.map((situation) => ({ situation, emailEnabled: enabled.get(situation) ?? false }));
  }

  updateEmailSetting(actorUserId: string, key: string, input: EmailSettingInput) {
    return this.command(() => withIdempotency(this.pool, {
      userId: actorUserId,
      operation: "tracking_email_settings_update",
      key,
      resourceId: actorUserId,
      fingerprint: emailSettingFingerprint({ userId: actorUserId, body: input }),
    }, async (client) => {
      await client.query(
        `INSERT INTO tracking_email_settings (situation, email_enabled, updated_at)
         VALUES ($1, $2, clock_timestamp())
         ON CONFLICT (situation) DO UPDATE
         SET email_enabled = EXCLUDED.email_enabled, updated_at = clock_timestamp()`,
        [input.situation, input.emailEnabled],
      );
      return { situation: input.situation, emailEnabled: input.emailEnabled };
    }));
  }

  async notifications(recipientUserId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
    const rows = await this.pool.query<{
      id: string;
      situation: string;
      payload: unknown;
      createdAt: Date;
      readAt: Date | null;
      containerId: string | null;
      freightBookingId: string | null;
    }>(
      `SELECT id, situation, payload, created_at AS "createdAt", read_at AS "readAt",
              container_id AS "containerId", freight_booking_id AS "freightBookingId"
       FROM tracking_notifications
       WHERE recipient_user_id = $1::uuid AND channel = 'in_app'
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [recipientUserId, limit, offset],
    );
    const total = await this.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM tracking_notifications
       WHERE recipient_user_id = $1::uuid AND channel = 'in_app'`,
      [recipientUserId],
    );
    return {
      page,
      limit,
      total: total.rows[0]?.count ?? 0,
      items: rows.rows.map((row) => ({
        id: row.id,
        situation: row.situation,
        payload: row.payload,
        createdAt: row.createdAt.toISOString(),
        readAt: row.readAt ? row.readAt.toISOString() : null,
        containerId: row.containerId,
        freightBookingId: row.freightBookingId,
      })),
    };
  }

  async markRead(recipientUserId: string, notificationId: string) {
    const rows = await this.pool.query<{ id: string; readAt: Date }>(
      `UPDATE tracking_notifications
       SET read_at = COALESCE(read_at, clock_timestamp())
       WHERE id = $1::uuid AND recipient_user_id = $2::uuid AND channel = 'in_app'
       RETURNING id, read_at AS "readAt"`,
      [notificationId, recipientUserId],
    );
    const row = rows.rows[0];
    if (!row) {
      throw commandHttpException(commandFailure({ statusCode: 404, message: "Notification not found" }));
    }
    return { id: row.id, readAt: row.readAt.toISOString() };
  }

  private async command<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      if (isPgError(error, "23503") || isPgError(error, "23514") || isPgError(error, "23505")) {
        throw commandHttpException(commandFailure(INVALID));
      }
      throw error;
    }
  }
}
