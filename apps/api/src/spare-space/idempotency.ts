import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from "@nestjs/common";
import pg from "pg";
import { withDeadlockRetries } from "./deadlock";
import { idempotencyScope } from "./reserve.fingerprint";

const IDEMPOTENCY_WAIT_MS = 10_000;
const LOCK_TIMEOUT = "2s";
const MISMATCH = { statusCode: 409, message: "Idempotency key was reused with a different request" };
const IN_PROGRESS = {
  statusCode: 409,
  message: "Idempotency request is still in progress",
  code: "IDEMPOTENCY_IN_PROGRESS",
};

export class CommandFailure extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function commandFailure(body: { statusCode: number; message: string; code?: string }): CommandFailure {
  return new CommandFailure(body.statusCode, body.message, body.code);
}

export function commandHttpException(error: CommandFailure): HttpException {
  const body = {
    statusCode: error.statusCode,
    message: error.message,
    ...(error.code ? { code: error.code } : {}),
  };
  if (error.statusCode === 404) {
    return new NotFoundException(body);
  }
  if (error.statusCode === 409) {
    return new ConflictException(body);
  }
  return new BadRequestException(body);
}

export function isPgError(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

export async function withIdempotency<T>(
  pool: pg.Pool,
  input: { userId: string; operation: string; key: string; fingerprint: string; resourceId: string },
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const scope = idempotencyScope(input.userId, input.operation, input.key);
  const started = Date.now();
  for (;;) {
    const client = await pool.connect();
    let held = false;
    let released = false;
    const finish = async (): Promise<void> => {
      if (released) {
        return;
      }
      released = true;
      if (!held) {
        client.release();
        return;
      }
      try {
        await client.query(`SELECT pg_advisory_unlock(hashtextextended($1::text, 0::bigint))`, [scope]);
        client.release();
      } catch {
        client.release(true);
      }
    };
    try {
      const existing = await readIdempotency(client, input.operation, input.userId, input.key);
      if (existing) {
        return replay<T>(existing, input.fingerprint);
      }
      const locked = await client.query<{ locked: boolean }>(
        `SELECT pg_try_advisory_lock(hashtextextended($1::text, 0::bigint)) AS locked`,
        [scope],
      );
      if (locked.rows[0]?.locked) {
        held = true;
        return await withDeadlockRetries(() => commitCommand(client, input, work));
      }
    } finally {
      await finish();
    }
    if (Date.now() - started >= IDEMPOTENCY_WAIT_MS) {
      throw new CommandFailure(IN_PROGRESS.statusCode, IN_PROGRESS.message, IN_PROGRESS.code);
    }
    await delay(Math.min(50, IDEMPOTENCY_WAIT_MS - (Date.now() - started)));
  }
}

async function commitCommand<T>(
  client: pg.PoolClient,
  input: { userId: string; operation: string; key: string; fingerprint: string; resourceId: string },
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  await client.query("BEGIN");
  try {
    const existing = await readIdempotency(client, input.operation, input.userId, input.key);
    if (existing) {
      await client.query("ROLLBACK");
      return replay<T>(existing, input.fingerprint);
    }
    const body = await work(client);
    await client.query(
      `INSERT INTO idempotency_records
        (user_id, operation, idempotency_key, fingerprint, resource_id, http_status, response_body)
       VALUES ($1::uuid, $2, $3, $4, $5::uuid, 200, $6::jsonb)`,
      [
        input.userId.toLowerCase(),
        input.operation,
        input.key,
        input.fingerprint,
        input.resourceId.toLowerCase(),
        JSON.stringify(body),
      ],
    );
    await client.query("COMMIT");
    return body;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

export async function lockRows<T extends pg.QueryResultRow>(
  client: pg.PoolClient,
  sql: string,
  params: unknown[],
  code: "QUANTITY_LOCK_TIMEOUT" | "ALLOCATION_LOCK_TIMEOUT",
  message: string,
): Promise<pg.QueryResult<T>> {
  await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
  try {
    const result = await client.query<T>(sql, params);
    await client.query(`SET LOCAL lock_timeout = '0'`);
    return result;
  } catch (error) {
    if (isPgError(error, "55P03")) {
      throw new CommandFailure(409, message, code);
    }
    throw error;
  }
}

async function readIdempotency(
  client: pg.PoolClient,
  operation: string,
  userId: string,
  key: string,
): Promise<{ fingerprint: string; response_body: unknown } | undefined> {
  const result = await client.query<{ fingerprint: string; response_body: unknown }>(
    `SELECT fingerprint, response_body
     FROM idempotency_records
     WHERE user_id = $1::uuid AND operation = $2 AND idempotency_key = $3`,
    [userId.toLowerCase(), operation, key],
  );
  return result.rows[0];
}

function replay<T>(record: { fingerprint: string; response_body: unknown }, fingerprint: string): T {
  if (record.fingerprint !== fingerprint) {
    throw commandFailure(MISMATCH);
  }
  return record.response_body as T;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms));
  });
}
