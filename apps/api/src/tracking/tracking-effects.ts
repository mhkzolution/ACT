import { randomUUID } from "node:crypto";
import type pg from "pg";

export const TRACKING_SITUATIONS = ["eta_change", "delay_alert", "tracking_fields_changed"] as const;
export type TrackingSituation = (typeof TRACKING_SITUATIONS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

export function delayActive(eta: Date | null, status: string | null, now: Date): boolean {
  if (!eta || status === "Arrived" || status === "Completed") {
    return false;
  }
  return now.getTime() >= eta.getTime() + DAY_MS;
}

export async function transactionNow(client: pg.PoolClient): Promise<Date> {
  const rows = await client.query<{ now: Date }>(`SELECT now() AS now`);
  const now = rows.rows[0]?.now;
  if (!now) {
    throw new Error("transaction timestamp is missing");
  }
  return now;
}

export function nextDelaySince(
  current: Date | null,
  active: boolean,
  now: Date,
): { delaySince: Date | null; changed: boolean; alert: boolean } {
  if (active && current === null) {
    return { delaySince: now, changed: true, alert: true };
  }
  if (!active && current !== null) {
    return { delaySince: null, changed: true, alert: false };
  }
  return { delaySince: current, changed: false, alert: false };
}

export async function writeTrackingNotifications(
  client: pg.PoolClient,
  input: {
    transactionId: string;
    containerId: string;
    freightBookingId: string;
    situations: TrackingSituation[];
    payload: Record<string, unknown>;
  },
): Promise<void> {
  if (input.situations.length === 0) {
    return;
  }
  const recipients = await client.query<{ id: string }>(
    `SELECT users.id
     FROM users
     JOIN roles ON roles.id = users.role_id
     WHERE users.status = 'active'
       AND (
         roles.code = 'SUPER_ADMIN'
         OR EXISTS (
           SELECT 1
           FROM role_permissions
           JOIN permissions ON permissions.id = role_permissions.permission_id
           WHERE role_permissions.role_id = users.role_id
             AND permissions.key = 'tracking.view'
             AND role_permissions.effect IN ('view', 'manage')
         )
       )`,
  );
  const settings = await client.query<{ situation: string; emailEnabled: boolean }>(
    `SELECT situation, email_enabled AS "emailEnabled" FROM tracking_email_settings`,
  );
  const emailOn = new Set(settings.rows.filter((row) => row.emailEnabled).map((row) => row.situation));
  for (const situation of input.situations) {
    for (const recipient of recipients.rows) {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO tracking_notifications (
           channel, situation, recipient_user_id, freight_booking_id, container_id, transaction_id, payload
         ) VALUES ('in_app', $1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::jsonb)
         ON CONFLICT (transaction_id, situation, recipient_user_id, channel) DO NOTHING
         RETURNING id`,
        [situation, recipient.id, input.freightBookingId, input.containerId, input.transactionId, JSON.stringify(input.payload)],
      );
      if (!emailOn.has(situation) || !inserted.rows[0]) {
        continue;
      }
      const email = await client.query<{ id: string }>(
        `INSERT INTO tracking_notifications (
           channel, situation, recipient_user_id, freight_booking_id, container_id, transaction_id, payload
         ) VALUES ('email', $1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::jsonb)
         ON CONFLICT (transaction_id, situation, recipient_user_id, channel) DO NOTHING
         RETURNING id`,
        [situation, recipient.id, input.freightBookingId, input.containerId, input.transactionId, JSON.stringify(input.payload)],
      );
      const notificationId = email.rows[0]?.id;
      if (!notificationId) {
        continue;
      }
      await client.query(
        `INSERT INTO worker_jobs (job_type, payload, idempotency_key, state)
         VALUES ('tracking_email_send', $1::jsonb, $2, 'pending')
         ON CONFLICT (job_type, idempotency_key) DO NOTHING`,
        [JSON.stringify({ notificationId }), notificationId],
      );
    }
  }
}

export function notificationTransactionId(): string {
  return randomUUID();
}

export function situationsForChanges(
  changes: Array<{ fieldName: string }>,
  delayAlert: boolean,
): TrackingSituation[] {
  const situations: TrackingSituation[] = [];
  if (changes.some((change) => change.fieldName === "eta")) {
    situations.push("eta_change");
  }
  if (changes.some((change) => change.fieldName !== "eta")) {
    situations.push("tracking_fields_changed");
  }
  if (delayAlert) {
    situations.push("delay_alert");
  }
  return situations;
}
