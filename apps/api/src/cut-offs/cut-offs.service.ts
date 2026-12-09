import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy } from "@nestjs/common";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import {
  CommandFailure,
  commandFailure,
  commandHttpException,
  isPgError,
  withIdempotency,
} from "../spare-space/idempotency";
import { canonicalJson } from "../spare-space/reserve.fingerprint";
import {
  ASSIGNED_SOURCE,
  type CutoffFields,
  type CutoffType,
  type FieldChange,
  createChanges,
  deleteChanges,
  mutationAllowed,
  updateChanges,
} from "./cutoff.rules";

const NOT_FOUND = { statusCode: 404, message: "Cut-off not found" };
const VOYAGE_NOT_FOUND = { statusCode: 404, message: "Voyage not found" };
const INACTIVE = { statusCode: 409, message: "Voyage is inactive" };
const ALREADY_DELETED = { statusCode: 409, message: "Cut-off is already deleted" };
const VERSION = { statusCode: 409, message: "Version conflict" };
const INVALID = { statusCode: 400, message: "Invalid request" };

type CutoffRow = CutoffFields & {
  id: string;
  voyageId: string;
  version: number;
  deletedAt: Date | string | null;
};

type HistoryRow = {
  id: string;
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
  reason: string;
  actorUserId: string;
  source: string;
  createdAt: Date | string;
};

type DeletedCutoffRow = {
  id: string;
  cutoffType: CutoffType;
  cutoffAt: Date | string;
  deletedAt: Date | string;
};

@Injectable()
export class CutoffsService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async list(voyageId: string) {
    await this.requireVoyage(this.pool, voyageId);
    const rows = await this.pool.query<CutoffRow>(
      `${CUTOFF_SELECT} WHERE voyage_id = $1 AND deleted_at IS NULL ORDER BY cutoff_at ASC, id ASC`,
      [voyageId],
    );
    return { items: rows.rows.map(present) };
  }

  async get(id: string) {
    const row = await this.pool.query<CutoffRow>(
      `${CUTOFF_SELECT} WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    const cutoff = row.rows[0];
    if (!cutoff) {
      throw new NotFoundException(NOT_FOUND);
    }
    return present(cutoff);
  }

  async history(id: string) {
    const parent = await this.pool.query(`SELECT id FROM voyage_cutoffs WHERE id = $1`, [id]);
    if (!parent.rows[0]) {
      throw new NotFoundException(NOT_FOUND);
    }
    const rows = await this.pool.query<HistoryRow>(
      `SELECT id,
              field_name AS "fieldName",
              previous_value AS "previousValue",
              new_value AS "newValue",
              reason,
              actor_user_id AS "actorUserId",
              source::text AS source,
              created_at AS "createdAt"
       FROM voyage_cutoff_field_changes
       WHERE voyage_cutoff_id = $1
       ORDER BY created_at ASC, id ASC`,
      [id],
    );
    return {
      items: rows.rows.map((row) => ({ ...row, createdAt: instant(row.createdAt) })),
    };
  }

  async listDeleted(voyageId: string) {
    await this.requireVoyage(this.pool, voyageId);
    const rows = await this.pool.query<DeletedCutoffRow>(
      `SELECT id,
              cutoff_type::text AS "cutoffType",
              cutoff_at AS "cutoffAt",
              deleted_at AS "deletedAt"
       FROM voyage_cutoffs
       WHERE voyage_id = $1 AND deleted_at IS NOT NULL
       ORDER BY deleted_at ASC, id ASC`,
      [voyageId],
    );
    return {
      items: rows.rows.map((row) => ({
        id: row.id,
        cutoffType: row.cutoffType,
        cutoffAt: instant(row.cutoffAt),
        deletedAt: instant(row.deletedAt),
      })),
    };
  }

  create(actorUserId: string, key: string, voyageId: string, input: CutoffFields & { reason: string }) {
    const id = randomUUID();
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "cutoff_create",
        key,
        resourceId: id,
        fingerprint: fingerprint("cutoff_create", actorUserId, { voyageId, ...input }),
      }, (client) => this.executeCreate(client, id, voyageId, actorUserId, input)),
    );
  }

  update(id: string, actorUserId: string, key: string, input: CutoffFields & { reason: string; version: number }) {
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "cutoff_update",
        key,
        resourceId: id,
        fingerprint: fingerprint("cutoff_update", actorUserId, input),
      }, (client) => this.executeUpdate(client, id, actorUserId, input)),
    );
  }

  remove(id: string, actorUserId: string, key: string, input: { reason: string; version: number }) {
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "cutoff_delete",
        key,
        resourceId: id,
        fingerprint: fingerprint("cutoff_delete", actorUserId, input),
      }, (client) => this.executeDelete(client, id, actorUserId, input)),
    );
  }

  private async executeCreate(
    client: pg.PoolClient,
    id: string,
    voyageId: string,
    actorUserId: string,
    input: CutoffFields & { reason: string },
  ) {
    await lockActiveVoyage(client, voyageId);
    await client.query(
      `INSERT INTO voyage_cutoffs (id, voyage_id, cutoff_type, cutoff_at, version, created_by_user_id)
       VALUES ($1, $2, $3::cutoff_type, $4, 1, $5)`,
      [id, voyageId, input.cutoffType, input.cutoffAt, actorUserId],
    );
    await writeChanges(client, id, actorUserId, input.reason, createChanges(input));
    return present(await readCutoff(client, id));
  }

  private async executeUpdate(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: CutoffFields & { reason: string; version: number },
  ) {
    const current = await lockCutoff(client, id);
    if (current.deletedAt) {
      throw commandFailure(NOT_FOUND);
    }
    if (current.version !== input.version) {
      throw commandFailure(VERSION);
    }
    const next = { cutoffType: input.cutoffType, cutoffAt: input.cutoffAt };
    const changes = updateChanges(current, next);
    if (changes.length > 0) {
      const updated = await client.query(
        `UPDATE voyage_cutoffs
         SET cutoff_type = $2::cutoff_type, cutoff_at = $3, version = version + 1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND version = $4 AND deleted_at IS NULL`,
        [id, next.cutoffType, next.cutoffAt, current.version],
      );
      if (updated.rowCount !== 1) {
        throw commandFailure(VERSION);
      }
      await writeChanges(client, id, actorUserId, input.reason, changes);
    }
    return present(await readCutoff(client, id));
  }

  private async executeDelete(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: { reason: string; version: number },
  ) {
    const current = await lockCutoff(client, id);
    if (current.deletedAt) {
      throw commandFailure(ALREADY_DELETED);
    }
    if (current.version !== input.version) {
      throw commandFailure(VERSION);
    }
    const deletedAt = new Date();
    const updated = await client.query(
      `UPDATE voyage_cutoffs
       SET deleted_at = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND version = $3 AND deleted_at IS NULL`,
      [id, deletedAt, current.version],
    );
    if (updated.rowCount !== 1) {
      throw commandFailure(VERSION);
    }
    await writeChanges(client, id, actorUserId, input.reason, deleteChanges(current, deletedAt.toISOString()));
    return { ...present(current), version: current.version + 1 };
  }

  private async requireVoyage(db: pg.Pool | pg.PoolClient, voyageId: string): Promise<void> {
    const rows = await db.query(`SELECT id FROM voyages WHERE id = $1`, [voyageId]);
    if (!rows.rows[0]) {
      throw new NotFoundException(VOYAGE_NOT_FOUND);
    }
  }

  private async command<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      if (isPgError(error, "23503") || isPgError(error, "23514") || isPgError(error, "22007")) {
        throw new BadRequestException(INVALID);
      }
      throw error;
    }
  }
}

const CUTOFF_SELECT = `
  SELECT id,
         voyage_id AS "voyageId",
         cutoff_type::text AS "cutoffType",
         cutoff_at AS "cutoffAt",
         version,
         deleted_at AS "deletedAt"
  FROM voyage_cutoffs
`;

async function lockActiveVoyage(client: pg.PoolClient, voyageId: string): Promise<void> {
  const rows = await client.query<{ status: string }>(
    `SELECT id, voyage_number AS "voyageNumber", vessel_id AS "vesselId", etd, status::text AS status, version
     FROM voyages
     WHERE id = $1
     FOR UPDATE`,
    [voyageId],
  );
  const voyage = rows.rows[0];
  if (!voyage) {
    throw commandFailure(VOYAGE_NOT_FOUND);
  }
  if (!mutationAllowed(voyage.status)) {
    throw commandFailure(INACTIVE);
  }
}

async function lockCutoff(client: pg.PoolClient, id: string): Promise<CutoffRow> {
  const located = await client.query<{ voyageId: string }>(
    `SELECT voyage_id AS "voyageId" FROM voyage_cutoffs WHERE id = $1`,
    [id],
  );
  const voyageId = located.rows[0]?.voyageId;
  if (!voyageId) {
    throw commandFailure(NOT_FOUND);
  }
  await lockActiveVoyage(client, voyageId);
  const rows = await client.query<CutoffRow>(`${CUTOFF_SELECT} WHERE id = $1 FOR UPDATE`, [id]);
  const cutoff = rows.rows[0];
  if (!cutoff) {
    throw commandFailure(NOT_FOUND);
  }
  return { ...cutoff, version: Number(cutoff.version), cutoffAt: instant(cutoff.cutoffAt) };
}

async function readCutoff(client: pg.PoolClient, id: string): Promise<CutoffRow> {
  const rows = await client.query<CutoffRow>(`${CUTOFF_SELECT} WHERE id = $1 AND deleted_at IS NULL`, [id]);
  const cutoff = rows.rows[0];
  if (!cutoff) {
    throw commandFailure(NOT_FOUND);
  }
  return cutoff;
}

async function writeChanges(
  client: pg.PoolClient,
  cutoffId: string,
  actorUserId: string,
  reason: string,
  changes: FieldChange[],
): Promise<void> {
  for (const change of changes) {
    await client.query(
      `INSERT INTO voyage_cutoff_field_changes
        (id, voyage_cutoff_id, field_name, previous_value, new_value, reason, actor_user_id, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::cutoff_source)`,
      [randomUUID(), cutoffId, change.fieldName, change.previousValue, change.newValue, reason, actorUserId, ASSIGNED_SOURCE],
    );
  }
}

function present(row: CutoffRow) {
  return {
    id: row.id,
    voyageId: row.voyageId,
    cutoffType: row.cutoffType as CutoffType,
    cutoffAt: instant(row.cutoffAt),
    version: Number(row.version),
  };
}

function instant(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function fingerprint(operation: string, userId: string, payload: unknown): string {
  return createHash("sha256").update(canonicalJson({ operation, payload, userId: userId.toLowerCase() })).digest("hex");
}

export function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? "";
  if (key.length < 1 || key.length > 255) {
    throw new BadRequestException(INVALID);
  }
  return key;
}
