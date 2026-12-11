import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import { randomUUID } from "node:crypto";
import pg from "pg";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abuseIpKey } from "../src/auth/abuse-redis";
import { LOGIN_SLEEPER } from "../src/auth/login-sleeper";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import { reconcileDelay } from "../src/tracking/tracking-approval";
import { dispatchTrackingJob, runTrackingWorkerOnce } from "../src/tracking/tracking-worker";
import { deleteMasterFixtures, deleteUserByEmail, ownerDb } from "./test-owner";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };
const VERSION = { statusCode: 409, message: "Version conflict" };
const CLOSED = { statusCode: 409, message: "Round is closed" };
const MISMATCH = { statusCode: 409, message: "Idempotency key was reused with a different request" };

describe("tracking proposals, approval, and notifications", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let pool: pg.Pool;
  const password = "tracking-workflow-password";
  const emails: string[] = [];
  const carrierIds: string[] = [];
  const vesselIds: string[] = [];
  const voyageIds: string[] = [];
  const customerIds: string[] = [];
  let adminToken = "";
  let docToken = "";
  let viewToken = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LOGIN_SLEEPER)
      .useValue(async () => {})
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    redis = new Redis({
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });
    await redis.connect();
    await redis.del(abuseIpKey("127.0.0.1"));
    for (const [label, role] of [["admin", "ADMIN"], ["doc", "DOC"], ["view", "CS"]] as const) {
      const user = await createUser(prisma, label, role, password);
      emails.push(user.email);
      const token = await login(app, user.email, password);
      if (role === "ADMIN") adminToken = token;
      if (role === "DOC") docToken = token;
      if (role === "CS") viewToken = token;
    }
    await setGrant("CS", "tracking.approval.manage", "missing");
    await setGrant("CS", "tracking.current.update", "missing");
  });

  afterAll(async () => {
    await setGrant("CS", "tracking.approval.manage", "manage");
    await setGrant("CS", "tracking.current.update", "manage");
    await deleteMasterFixtures({ voyages: voyageIds, vessels: vesselIds, carriers: carrierIds, customers: customerIds });
    for (const email of emails) {
      await deleteUserByEmail(email);
    }
    await pool.end();
    await redis.quit();
    await app.close();
  });

  it("creates one proposal from a valid event and does not create a second on retry", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-02T00:00:00.000Z",
      payload: { eta: "2026-12-20T00:00:00.000Z", trackingStatus: "In Transit", locationText: "Sea" },
    });
    expect(created.status).toBe(201);
    await runTrackingWorkerOnce(pool, 100);
    const owner = await ownerDb();
    const proposals = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM tracking_proposals WHERE original_event_id = ${created.body.id}::uuid
    `;
    expect(proposals[0]?.count).toBe(1);
    await runTrackingWorkerOnce(pool, 100);
    const again = await owner.$queryRaw<Array<{ count: number; status: string }>>`
      SELECT count(*)::int AS count,
             (SELECT processing_status FROM tracking_events WHERE id = ${created.body.id}::uuid) AS status
      FROM tracking_proposals WHERE original_event_id = ${created.body.id}::uuid
    `;
    expect(again[0]).toEqual({ count: 1, status: "Processed" });
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/freight-bookings/${container.bookingId}/tracking`)
      .set("Authorization", `Bearer ${viewToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.containers[0].events[0].proposals).toHaveLength(1);
  });

  it("routes a Completed snapshot to Needs Review and stores no proposal", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-02T00:00:00.000Z",
      payload: { trackingStatus: "Completed" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const owner = await ownerDb();
    const rows = await owner.$queryRaw<Array<{ status: string; proposals: number; reason: string | null }>>`
      SELECT event.processing_status AS status,
             (SELECT count(*)::int FROM tracking_proposals WHERE original_event_id = event.id) AS proposals,
             (SELECT reason_code FROM tracking_event_review_history WHERE tracking_event_id = event.id LIMIT 1) AS reason
      FROM tracking_events AS event WHERE event.id = ${created.body.id}::uuid
    `;
    expect(rows[0]).toEqual({ status: "Needs Review", proposals: 0, reason: "completed_status_out_of_scope" });
  });

  it("approves a proposal, rejects a closed round, and denies tracking.view alone", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-01T00:00:00.000Z",
      payload: { eta: "2026-12-28T00:00:00.000Z", trackingStatus: "Loaded", locationText: "Yard" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const owner = await ownerDb();
    const proposal = await owner.$queryRaw<Array<{ proposalId: string; versionId: string }>>`
      SELECT proposal.id AS "proposalId", version.id AS "versionId"
      FROM tracking_proposals AS proposal
      JOIN proposal_versions AS version ON version.tracking_proposal_id = proposal.id
      WHERE proposal.original_event_id = ${created.body.id}::uuid
    `;
    const proposalId = proposal[0]?.proposalId;
    const versionId = proposal[0]?.versionId;
    const denied = await approve(app, viewToken, proposalId ?? "", { proposalVersionId: versionId, version: 1, reason: "No" });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(FORBIDDEN);
    const stale = await approve(app, docToken, proposalId ?? "", { proposalVersionId: versionId, version: 9, reason: "Stale" });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION);
    const key = randomUUID();
    const accepted = await approve(app, docToken, proposalId ?? "", {
      proposalVersionId: versionId,
      version: 1,
      reason: "Apply the carrier ETA",
    }, key);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({
      noOp: false,
      applied: true,
      historicalOnly: false,
      proposalId,
      proposalVersionId: versionId,
      version: 2,
    });
    const replay = await approve(app, docToken, proposalId ?? "", {
      proposalVersionId: versionId,
      version: 1,
      reason: "Apply the carrier ETA",
    }, key);
    expect(replay.body).toEqual(accepted.body);
    const mismatch = await approve(app, docToken, proposalId ?? "", {
      proposalVersionId: versionId,
      version: 1,
      reason: "Different reason",
    }, key);
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual(MISMATCH);
    const closed = await approve(app, docToken, proposalId ?? "", {
      proposalVersionId: versionId,
      version: 2,
      reason: "Again",
    });
    expect(closed.status).toBe(409);
    expect(closed.body).toEqual(CLOSED);
    const history = await owner.$queryRaw<Array<{ reason: string; eventId: string | null }>>`
      SELECT reason, tracking_event_id AS "eventId"
      FROM tracking_change_history WHERE container_id = ${container.containerId}::uuid
    `;
    expect(history.length).toBeGreaterThan(0);
    expect(history.every((row) => row.reason === "Apply the carrier ETA" && row.eventId === created.body.id)).toBe(true);
    const state = await owner.$queryRaw<Array<{ completedAt: Date | null; claimReleasedAt: Date | null; status: string }>>`
      SELECT container.completed_at AS "completedAt", container.claim_released_at AS "claimReleasedAt", state.tracking_status AS status
      FROM containers AS container
      JOIN container_tracking_states AS state ON state.container_id = container.id
      WHERE container.id = ${container.containerId}::uuid
    `;
    expect(state[0]).toMatchObject({ completedAt: null, claimReleasedAt: null, status: "Loaded" });
  });

  it("rejects without field history", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-03T00:00:00.000Z",
      payload: { trackingStatus: "Gate In" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const owner = await ownerDb();
    const proposal = await owner.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM tracking_proposals WHERE original_event_id = ${created.body.id}::uuid
    `;
    const rejected = await request(app.getHttpServer())
      .post(`/api/v1/tracking-proposals/${proposal[0]?.id}/reject`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", randomUUID())
      .send({ reason: "Duplicate of an earlier event" });
    expect(rejected.status).toBe(200);
    expect(rejected.body.applied).toBe(false);
    const history = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM tracking_change_history WHERE container_id = ${container.containerId}::uuid
    `;
    expect(history[0]?.count).toBe(0);
  });

  it("stores a no-op approval without history or notifications", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const owner = await ownerDb();
    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET eta = ${new Date("2026-12-28T00:00:00.000Z")}, tracking_status = 'Loaded', location_text = 'Yard'
      WHERE container_id = ${container.containerId}::uuid
    `;
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-01T00:00:00.000Z",
      payload: { eta: "2026-12-28T00:00:00.000Z", trackingStatus: "Loaded", locationText: "Yard" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const proposal = await owner.$queryRaw<Array<{ proposalId: string; versionId: string }>>`
      SELECT proposal.id AS "proposalId", version.id AS "versionId"
      FROM tracking_proposals AS proposal
      JOIN proposal_versions AS version ON version.tracking_proposal_id = proposal.id
      WHERE proposal.original_event_id = ${created.body.id}::uuid
    `;
    const accepted = await approve(app, adminToken, proposal[0]?.proposalId ?? "", {
      proposalVersionId: proposal[0]?.versionId,
      version: 1,
      reason: "Same values",
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ noOp: true, applied: true, version: 1 });
    const counts = await owner.$queryRaw<Array<{ history: number; notices: number; audit: number }>>`
      SELECT
        (SELECT count(*)::int FROM tracking_change_history WHERE container_id = ${container.containerId}::uuid) AS history,
        (SELECT count(*)::int FROM tracking_notifications WHERE container_id = ${container.containerId}::uuid) AS notices,
        (SELECT count(*)::int FROM security_audit_events WHERE target_id = ${container.containerId}::uuid AND action = 'tracking.approval.manage') AS audit
    `;
    expect(counts[0]).toEqual({ history: 0, notices: 0, audit: 1 });
  });

  it("keeps a newer manual correction ahead of an older approval timestamp", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-11-01T00:00:00.000Z",
      payload: { locationText: "Old yard", trackingStatus: "Pending" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const corrected = await request(app.getHttpServer())
      .patch(`/api/v1/containers/${container.containerId}/tracking`)
      .set("Authorization", `Bearer ${docToken}`)
      .set("Idempotency-Key", randomUUID())
      .send({ version: 1, reason: "Correct the yard", locationText: "New yard" });
    expect(corrected.status).toBe(200);
    const owner = await ownerDb();
    const proposal = await owner.$queryRaw<Array<{ proposalId: string; versionId: string }>>`
      SELECT proposal.id AS "proposalId", version.id AS "versionId"
      FROM tracking_proposals AS proposal
      JOIN proposal_versions AS version ON version.tracking_proposal_id = proposal.id
      WHERE proposal.original_event_id = ${created.body.id}::uuid
    `;
    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET manual_corrected_at = clock_timestamp() + interval '1 day'
      WHERE container_id = ${container.containerId}::uuid
    `;
    const blocked = await approve(app, adminToken, proposal[0]?.proposalId ?? "", {
      proposalVersionId: proposal[0]?.versionId,
      version: corrected.body.version,
      reason: "Older than the correction",
    });
    expect(blocked.status).toBe(200);
    expect(blocked.body.applied).toBe(false);
    expect(blocked.body.blockedByCorrection).toBe(true);
    const location = await owner.$queryRaw<Array<{ locationText: string | null }>>`
      SELECT location_text AS "locationText" FROM container_tracking_states WHERE container_id = ${container.containerId}::uuid
    `;
    expect(location[0]?.locationText).toBe("New yard");
  });

  it("records bulk success once and writes nothing for a lost lease", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-04T00:00:00.000Z",
      payload: { trackingStatus: "Discharged", locationText: "Berth" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const owner = await ownerDb();
    const proposal = await owner.$queryRaw<Array<{ proposalId: string; versionId: string }>>`
      SELECT proposal.id AS "proposalId", version.id AS "versionId"
      FROM tracking_proposals AS proposal
      JOIN proposal_versions AS version ON version.tracking_proposal_id = proposal.id
      WHERE proposal.original_event_id = ${created.body.id}::uuid
    `;
    const key = randomUUID();
    const accepted = await request(app.getHttpServer())
      .post("/api/v1/tracking-proposals/bulk-approve")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key)
      .send({
        items: [{
          proposalId: proposal[0]?.proposalId,
          proposalVersionId: proposal[0]?.versionId,
          version: 1,
          reason: "Bulk apply",
        }],
      });
    expect(accepted.status).toBe(202);
    const replay = await request(app.getHttpServer())
      .post("/api/v1/tracking-proposals/bulk-approve")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key)
      .send({
        items: [{
          proposalId: proposal[0]?.proposalId,
          proposalVersionId: proposal[0]?.versionId,
          version: 1,
          reason: "Bulk apply",
        }],
      });
    expect(replay.body).toEqual(accepted.body);
    await runTrackingWorkerOnce(pool, 100);
    await runTrackingWorkerOnce(pool, 100);
    const results = await owner.$queryRaw<Array<{ outcome: string; decisions: number }>>`
      SELECT result.outcome,
             (SELECT count(*)::int FROM approval_decisions AS decision
              JOIN proposal_versions AS version ON version.id = decision.proposal_version_id
              WHERE version.tracking_proposal_id = ${proposal[0]?.proposalId}::uuid) AS decisions
      FROM bulk_approval_results AS result
      WHERE result.proposal_id = ${proposal[0]?.proposalId}::uuid
    `;
    expect(results).toEqual([{ outcome: "success", decisions: 1 }]);
    const lost = await owner.$queryRaw<Array<{ id: string; leaseToken: string; payload: Record<string, unknown> }>>`
      INSERT INTO bulk_approval_receipts (user_id, idempotency_key, fingerprint)
      SELECT id, ${randomUUID()}, repeat('a', 64) FROM users WHERE email = ${emails[0]}
      RETURNING id
    `;
    const job = await owner.$queryRaw<Array<{ id: string }>>`
      INSERT INTO worker_jobs (job_type, payload, idempotency_key, state, lease_token, locked_until)
      VALUES (
        'bulk_proposal_approval',
        ${JSON.stringify({ receiptId: lost[0]?.id, proposalId: proposal[0]?.proposalId })}::jsonb,
        ${randomUUID()},
        'leased',
        ${randomUUID()}::uuid,
        clock_timestamp() + interval '60 seconds'
      )
      RETURNING id
    `;
    await dispatchTrackingJob(pool, {
      id: job[0]?.id ?? "",
      jobType: "bulk_proposal_approval",
      payload: { receiptId: lost[0]?.id, proposalId: proposal[0]?.proposalId },
      leaseToken: randomUUID(),
    });
    const extra = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM approval_decisions AS decision
      JOIN proposal_versions AS version ON version.id = decision.proposal_version_id
      WHERE version.tracking_proposal_id = ${proposal[0]?.proposalId}::uuid
    `;
    expect(extra[0]?.count).toBe(1);
  });

  it("records one failed email delivery and does not retry it", async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { email: emails[0] } });
    const owner = await ownerDb();
    await owner.$executeRaw`
      INSERT INTO tracking_email_settings (situation, email_enabled)
      VALUES ('eta_change', true)
      ON CONFLICT (situation) DO UPDATE SET email_enabled = true
    `;
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const corrected = await request(app.getHttpServer())
      .patch(`/api/v1/containers/${container.containerId}/tracking`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID())
      .send({ version: 1, reason: "Move the ETA", eta: "2026-12-30T00:00:00.000Z" });
    expect(corrected.status).toBe(200);
    const before = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM tracking_email_deliveries
    `;
    await runTrackingWorkerOnce(pool, 50);
    const deliveries = await owner.$queryRaw<Array<{ state: string; errorText: string | null }>>`
      SELECT delivery.state, delivery.error_text AS "errorText"
      FROM tracking_email_deliveries AS delivery
      JOIN tracking_notifications AS notice ON notice.id = delivery.tracking_notification_id
      WHERE notice.container_id = ${container.containerId}::uuid
    `;
    expect(deliveries.length).toBeGreaterThan(0);
    expect(deliveries.every((row) => row.state === "failed" && row.errorText === "No email provider is configured")).toBe(true);
    await runTrackingWorkerOnce(pool, 50);
    const after = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count
      FROM tracking_email_deliveries AS delivery
      JOIN tracking_notifications AS notice ON notice.id = delivery.tracking_notification_id
      WHERE notice.container_id = ${container.containerId}::uuid
    `;
    expect(after[0]?.count).toBe(deliveries.length);
    expect(before[0]?.count).toBeGreaterThanOrEqual(0);
    const listed = await request(app.getHttpServer())
      .get("/api/v1/tracking-notifications")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listed.status).toBe(200);
    const unread = (listed.body.items as Array<{ id: string; readAt: string | null }>).find((item) => item.readAt === null);
    if (unread) {
      const marked = await request(app.getHttpServer())
        .patch(`/api/v1/tracking-notifications/${unread.id}/read`)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(marked.status).toBe(200);
      expect(marked.body.readAt).toEqual(expect.any(String));
    }
    const denied = await request(app.getHttpServer())
      .get("/api/v1/tracking-email-settings")
      .set("Authorization", `Bearer ${docToken}`);
    expect(denied.status).toBe(403);
    const settings = await request(app.getHttpServer())
      .patch("/api/v1/tracking-email-settings")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID())
      .send({ situation: "eta_change", emailEnabled: false });
    expect(settings.status).toBe(200);
    expect(settings.body).toEqual({ situation: "eta_change", emailEnabled: false });
    expect(admin.id).toEqual(expect.any(String));
  });

  it("writes a Delay Alert only on a rising edge", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const owner = await ownerDb();
    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET eta = '2020-01-01T00:00:00.000Z'::timestamptz,
          tracking_status = 'In Transit',
          delay_since = NULL
      WHERE container_id = ${container.containerId}::uuid
    `;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await reconcileDelay(client, container.containerId);
      await client.query("COMMIT");
      await client.query("BEGIN");
      await reconcileDelay(client, container.containerId);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    expect(await delayAlerts(container.containerId)).toBe(1);
    const delayed = await owner.$queryRaw<Array<{ delaySince: Date | null }>>`
      SELECT delay_since AS "delaySince" FROM container_tracking_states
      WHERE container_id = ${container.containerId}::uuid
    `;
    expect(delayed[0]?.delaySince).not.toBeNull();

    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET eta = '2027-12-01T00:00:00.000Z'::timestamptz
      WHERE container_id = ${container.containerId}::uuid
    `;
    const falling = await pool.connect();
    try {
      await falling.query("BEGIN");
      await reconcileDelay(falling, container.containerId);
      await falling.query("COMMIT");
    } finally {
      falling.release();
    }
    expect(await delayAlerts(container.containerId)).toBe(1);
    const cleared = await owner.$queryRaw<Array<{ delaySince: Date | null }>>`
      SELECT delay_since AS "delaySince" FROM container_tracking_states
      WHERE container_id = ${container.containerId}::uuid
    `;
    expect(cleared[0]?.delaySince).toBeNull();

    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET eta = '2020-01-01T00:00:00.000Z'::timestamptz, delay_since = NULL
      WHERE container_id = ${container.containerId}::uuid
    `;
    const again = await pool.connect();
    try {
      await again.query("BEGIN");
      await reconcileDelay(again, container.containerId);
      await again.query("COMMIT");
    } finally {
      again.release();
    }
    expect(await delayAlerts(container.containerId)).toBe(2);
  });

  it("does not alert for Arrived or Completed and does not duplicate a concurrent reconciliation", async () => {
    const arrived = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const completed = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const owner = await ownerDb();
    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET eta = '2020-01-01T00:00:00.000Z'::timestamptz,
          tracking_status = 'Arrived',
          delay_since = NULL
      WHERE container_id = ${arrived.containerId}::uuid
    `;
    await owner.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE container_tracking_states
        SET eta = '2020-01-01T00:00:00.000Z'::timestamptz,
            tracking_status = 'Completed',
            delay_since = NULL
        WHERE container_id = ${completed.containerId}::uuid
      `;
      await tx.$executeRaw`
        UPDATE containers
        SET completed_at = clock_timestamp()
        WHERE id = ${completed.containerId}::uuid
      `;
    });
    for (const containerId of [arrived.containerId, completed.containerId]) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await reconcileDelay(client, containerId);
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      expect(await delayAlerts(containerId)).toBe(0);
    }

    const raced = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    await owner.$executeRaw`
      UPDATE container_tracking_states
      SET eta = '2020-01-01T00:00:00.000Z'::timestamptz,
          tracking_status = 'In Transit',
          delay_since = NULL
      WHERE container_id = ${raced.containerId}::uuid
    `;
    const left = await pool.connect();
    const right = await pool.connect();
    try {
      await Promise.all([
        (async () => {
          await left.query("BEGIN");
          await reconcileDelay(left, raced.containerId);
          await left.query("COMMIT");
        })(),
        request(app.getHttpServer())
          .patch(`/api/v1/containers/${raced.containerId}/tracking`)
          .set("Authorization", `Bearer ${adminToken}`)
          .set("Idempotency-Key", randomUUID())
          .send({ version: 1, reason: "Move the yard", locationText: "Concurrent yard" }),
      ]);
    } finally {
      await left.query("ROLLBACK").catch(() => undefined);
      left.release();
      right.release();
    }
    expect(await delayAlerts(raced.containerId)).toBe(1);
  });

  it("returns one bulk receipt for the same fingerprint and conflicts on a different one", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-05T00:00:00.000Z",
      payload: { trackingStatus: "Discharged", locationText: "Berth" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const owner = await ownerDb();
    const proposal = await owner.$queryRaw<Array<{ proposalId: string; versionId: string }>>`
      SELECT proposal.id AS "proposalId", version.id AS "versionId"
      FROM tracking_proposals AS proposal
      JOIN proposal_versions AS version ON version.tracking_proposal_id = proposal.id
      WHERE proposal.original_event_id = ${created.body.id}::uuid
    `;
    const key = randomUUID();
    const body = {
      items: [{
        proposalId: proposal[0]?.proposalId,
        proposalVersionId: proposal[0]?.versionId,
        version: 1,
        reason: "Bulk apply",
      }],
    };
    const [first, second] = await Promise.all([
      request(app.getHttpServer()).post("/api/v1/tracking-proposals/bulk-approve").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", key).send(body),
      request(app.getHttpServer()).post("/api/v1/tracking-proposals/bulk-approve").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", key).send(body),
    ]);
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(second.body).toEqual(first.body);
    const jobs = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM worker_jobs
      WHERE job_type = 'bulk_proposal_approval' AND payload->>'receiptId' = ${first.body.receiptId}
    `;
    expect(jobs[0]?.count).toBe(1);

    const other = randomUUID();
    const [accepted, conflict] = await Promise.all([
      request(app.getHttpServer()).post("/api/v1/tracking-proposals/bulk-approve").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", other).send(body),
      request(app.getHttpServer()).post("/api/v1/tracking-proposals/bulk-approve").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", other).send({
        items: [{ ...body.items[0], reason: "Different bulk reason" }],
      }),
    ]);
    const statuses = [accepted.status, conflict.status].sort();
    expect(statuses).toEqual([202, 409]);
    const stored = [accepted, conflict].find((response) => response.status === 202);
    const mismatched = [accepted, conflict].find((response) => response.status === 409);
    expect(mismatched?.body).toEqual(MISMATCH);
    const otherJobs = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM worker_jobs
      WHERE job_type = 'bulk_proposal_approval' AND payload->>'receiptId' = ${stored?.body.receiptId}
    `;
    expect(otherJobs[0]?.count).toBe(1);
  });

  it("replays a corrected proposal and refuses a second validation job", async () => {
    const container = await draft(app, adminToken, carrierIds, vesselIds, voyageIds, customerIds);
    const created = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-06T00:00:00.000Z",
      payload: { trackingStatus: "Completed", locationText: "Done" },
    });
    await runTrackingWorkerOnce(pool, 100);
    const key = randomUUID();
    const body = { trackingStatus: "Discharged", locationText: "Corrected berth" };
    const first = await request(app.getHttpServer())
      .post(`/api/v1/tracking-events/${created.body.id}/corrected-proposal`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key)
      .send(body);
    const replay = await request(app.getHttpServer())
      .post(`/api/v1/tracking-events/${created.body.id}/corrected-proposal`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key)
      .send(body);
    expect(first.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    const conflict = await request(app.getHttpServer())
      .post(`/api/v1/tracking-events/${created.body.id}/corrected-proposal`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", key)
      .send({ trackingStatus: "Loaded", locationText: "Different correction" });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual(MISMATCH);
    const denied = await request(app.getHttpServer())
      .post(`/api/v1/tracking-events/${created.body.id}/corrected-proposal`)
      .set("Authorization", `Bearer ${viewToken}`)
      .set("Idempotency-Key", randomUUID())
      .send(body);
    expect(denied.status).toBe(403);
    const owner = await ownerDb();
    const proposals = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM tracking_proposals WHERE original_event_id = ${created.body.id}::uuid
    `;
    expect(proposals[0]?.count).toBe(1);
    const payload = await owner.$queryRaw<Array<{ payload: { trackingStatus?: string } }>>`
      SELECT payload FROM tracking_events WHERE id = ${created.body.id}::uuid
    `;
    expect(payload[0]?.payload.trackingStatus).toBe("Completed");

    const pending = await postEvent(app, adminToken, {
      containerId: container.containerId,
      occurredAt: "2026-12-07T00:00:00.000Z",
      payload: { locationText: "Waiting" },
    });
    const queued = await request(app.getHttpServer())
      .post(`/api/v1/tracking-events/${pending.body.id}/reprocess`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID());
    expect(queued.status).toBe(409);
    expect(queued.body.message).toBe("Validation is already queued");
    const jobs = await owner.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM worker_jobs
      WHERE job_type = 'tracking_event_validate' AND idempotency_key = ${pending.body.id}
    `;
    expect(jobs[0]?.count).toBe(1);
  });
});

function approve(
  app: NestExpressApplication,
  token: string,
  proposalId: string,
  body: unknown,
  key = randomUUID(),
) {
  return request(app.getHttpServer())
    .post(`/api/v1/tracking-proposals/${proposalId}/approve`)
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", key)
    .send(body);
}

function postEvent(app: NestExpressApplication, token: string, body: unknown) {
  return request(app.getHttpServer())
    .post("/api/v1/tracking-events")
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", randomUUID())
    .send(body);
}

async function draft(
  app: NestExpressApplication,
  token: string,
  carrierIds: string[],
  vesselIds: string[],
  voyageIds: string[],
  customerIds: string[],
) {
  const carrier = await request(app.getHttpServer()).post("/api/v1/carriers").set("Authorization", `Bearer ${token}`).send({
    code: `CR${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    name: "Workflow carrier",
  });
  carrierIds.push(carrier.body.id);
  const vessel = await request(app.getHttpServer()).post("/api/v1/vessels").set("Authorization", `Bearer ${token}`).send({
    code: `VS${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    name: "Workflow vessel",
    carrierId: carrier.body.id,
  });
  vesselIds.push(vessel.body.id);
  const voyage = await request(app.getHttpServer()).post("/api/v1/voyages").set("Authorization", `Bearer ${token}`).send({
    voyageNumber: `VY${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    vesselId: vessel.body.id,
  });
  voyageIds.push(voyage.body.id);
  const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${token}`).send({
    companyName: `Workflow Customer ${Math.random().toString(36).slice(2, 8)}`,
    address: "1 Road",
    subDistrict: "Sub",
    district: "District",
    province: "Bangkok",
    postalCode: "10110",
    country: "th",
  });
  customerIds.push(customer.body.id);
  const created = await request(app.getHttpServer())
    .post("/api/v1/freight-bookings")
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", randomUUID())
    .send({
      customerId: customer.body.id,
      voyageId: voyage.body.id,
      bookingNumber: `WB${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      containers: [{ containerNumber: `MSCU${Math.floor(Math.random() * 10_000_000).toString().padStart(7, "0")}` }],
    });
  const detail = await request(app.getHttpServer())
    .get(`/api/v1/freight-bookings/${created.body.id}/tracking`)
    .set("Authorization", `Bearer ${token}`);
  return { bookingId: created.body.id as string, containerId: detail.body.containers[0].id as string };
}

async function setGrant(roleCode: string, key: string, effect: "manage" | "missing"): Promise<void> {
  const owner = await ownerDb();
  const role = await owner.role.findUniqueOrThrow({ where: { code: roleCode } });
  const permission = await owner.permission.findUniqueOrThrow({ where: { key } });
  if (effect === "missing") {
    await owner.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: permission.id } });
    return;
  }
  await owner.rolePermission.upsert({
    where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
    create: { roleId: role.id, permissionId: permission.id, effect },
    update: { effect },
  });
}

async function delayAlerts(containerId: string): Promise<number> {
  const owner = await ownerDb();
  const rows = await owner.$queryRaw<Array<{ count: number }>>`
    SELECT count(DISTINCT transaction_id)::int AS count
    FROM tracking_notifications
    WHERE container_id = ${containerId}::uuid
      AND situation = 'delay_alert'
      AND channel = 'in_app'
  `;
  return rows[0]?.count ?? 0;
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `tracking-workflow-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}
