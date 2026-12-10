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
  CREATE_REASON,
  type BookingFields,
  type ContactRecord,
  type ContactSnapshot,
  type DraftPatch,
  type FieldChange,
  type TaskState,
  type TaskType,
  applyDraftPatch,
  applyTaskPatch,
  buildDraft,
  cancelTask,
  createHistory,
  draftChanges,
  likePattern,
  newTasks,
  taskChanges,
  taskCreateHistory,
} from "./freight-booking.rules";

const NOT_FOUND = { statusCode: 404, message: "Freight Booking not found" };
const TASK_NOT_FOUND = { statusCode: 404, message: "DOC Task not found" };
const INVALID = { statusCode: 400, message: "Invalid request" };
const CANCELLED = { statusCode: 409, message: "Booking is cancelled" };
const ALREADY_CANCELLED = { statusCode: 409, message: "Booking is already cancelled" };
const VERSION = { statusCode: 409, message: "Version conflict" };
const NUMBER_USED = { statusCode: 409, message: "Booking number is already in use" };
const CLAIM_HELD = { statusCode: 409, message: "Container number is already claimed" };

type BookingRow = BookingFields & {
  id: string;
  status: "draft" | "cancelled";
  version: number;
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  customerCode: string;
  customerCompanyName: string;
  voyageNumber: string;
  shipperCode: string | null;
  shipperCompanyName: string | null;
  consigneeCode: string | null;
  consigneeCompanyName: string | null;
};

type TaskRow = TaskState & { id: string; freightBookingId: string };

const BOOKING_SELECT = `
  SELECT b.id,
         b.booking_number AS "bookingNumber",
         b.status,
         b.customer_id AS "customerId",
         b.shipper_id AS "shipperId",
         b.consignee_id AS "consigneeId",
         b.voyage_id AS "voyageId",
         b.customer_contact_id AS "customerContactId",
         b.customer_contact_name AS "customerContactName",
         b.customer_contact_email AS "customerContactEmail",
         b.customer_contact_phone AS "customerContactPhone",
         b.shipper_contact_id AS "shipperContactId",
         b.shipper_contact_name AS "shipperContactName",
         b.shipper_contact_email AS "shipperContactEmail",
         b.shipper_contact_phone AS "shipperContactPhone",
         b.consignee_contact_id AS "consigneeContactId",
         b.consignee_contact_name AS "consigneeContactName",
         b.consignee_contact_email AS "consigneeContactEmail",
         b.consignee_contact_phone AS "consigneeContactPhone",
         b.version,
         b.cancel_reason AS "cancelReason",
         b.cancelled_at AS "cancelledAt",
         b.cancelled_by_user_id AS "cancelledByUserId",
         b.created_at AS "createdAt",
         b.updated_at AS "updatedAt",
         b.created_by_user_id AS "createdByUserId",
         c.code AS "customerCode",
         c.company_name AS "customerCompanyName",
         v.voyage_number AS "voyageNumber",
         s.code AS "shipperCode",
         s.company_name AS "shipperCompanyName",
         g.code AS "consigneeCode",
         g.company_name AS "consigneeCompanyName"
  FROM freight_bookings b
  JOIN customers c ON c.id = b.customer_id
  JOIN voyages v ON v.id = b.voyage_id
  LEFT JOIN shippers s ON s.id = b.shipper_id
  LEFT JOIN consignees g ON g.id = b.consignee_id
`;

@Injectable()
export class FreightBookingsService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 8 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async list(query: { q: string | null; status: "draft" | "cancelled" | null; page: number; limit: number }) {
    const pattern = query.q ? likePattern(query.q) : null;
    const where = `
      WHERE ($1::text IS NULL OR b.booking_number ILIKE $1 ESCAPE '\\' OR c.code ILIKE $1 ESCAPE '\\' OR c.company_name ILIKE $1 ESCAPE '\\')
        AND ($2::text IS NULL OR b.status::text = $2)
    `;
    const params = [pattern, query.status];
    const total = await this.pool.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM freight_bookings b JOIN customers c ON c.id = b.customer_id ${where}`,
      params,
    );
    const rows = await this.pool.query<BookingRow>(
      `${BOOKING_SELECT} ${where} ORDER BY b.created_at DESC, b.id ASC LIMIT $3 OFFSET $4`,
      [...params, query.limit, (query.page - 1) * query.limit],
    );
    return {
      items: rows.rows.map((row) => listItem(present(row))),
      page: query.page,
      limit: query.limit,
      total: Number(total.rows[0]?.total ?? 0),
    };
  }

  async get(id: string) {
    const row = await this.pool.query<BookingRow>(`${BOOKING_SELECT} WHERE b.id = $1`, [id]);
    const booking = row.rows[0];
    if (!booking) {
      throw new NotFoundException(NOT_FOUND);
    }
    return detail(present(booking));
  }

  async history(id: string) {
    await this.get(id);
    const rows = await this.pool.query<{
      id: string;
      fieldName: string;
      previousValue: string | null;
      newValue: string | null;
      reason: string;
      actorUserId: string;
      createdAt: Date;
    }>(
      `SELECT id, field_name AS "fieldName", previous_value AS "previousValue", new_value AS "newValue",
              reason, actor_user_id AS "actorUserId", created_at AS "createdAt"
       FROM freight_booking_field_changes
       WHERE freight_booking_id = $1
       ORDER BY created_at ASC, id ASC`,
      [id],
    );
    return {
      items: rows.rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    };
  }

  async tasks(bookingId: string) {
    await this.get(bookingId);
    return { items: await this.readTasks(this.pool, bookingId) };
  }

  async task(id: string) {
    const task = await this.readTask(this.pool, id);
    if (!task) {
      throw new NotFoundException(TASK_NOT_FOUND);
    }
    return task;
  }

  create(actorUserId: string, key: string, input: Parameters<typeof buildDraft>[0] & { containers: Array<{ containerNumber: string }> }) {
    const id = randomUUID();
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "freight_booking_create",
        key,
        resourceId: id,
        fingerprint: fingerprint("freight_booking_create", actorUserId, input),
      }, (client) => this.executeCreate(client, id, actorUserId, input)),
    );
  }

  update(id: string, actorUserId: string, key: string, input: DraftPatch & { version: number; reason: string }) {
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "freight_booking_update",
        key,
        resourceId: id,
        fingerprint: fingerprint("freight_booking_update", actorUserId, input),
      }, (client) => this.executeUpdate(client, id, actorUserId, input)),
    );
  }

  cancel(id: string, actorUserId: string, key: string, input: { version: number; reason: string }) {
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "freight_booking_cancel",
        key,
        resourceId: id,
        fingerprint: fingerprint("freight_booking_cancel", actorUserId, input),
      }, (client) => this.executeCancel(client, id, actorUserId, input)),
    );
  }

  updateTask(
    id: string,
    actorUserId: string,
    key: string,
    input: {
      version: number;
      reason: string;
      status: "pending" | "completed";
      completedOn?: string | null;
      documentNumber?: string | null;
      remarks?: string | null;
    },
  ) {
    return this.command(() =>
      withIdempotency(this.pool, {
        userId: actorUserId,
        operation: "doc_task_update",
        key,
        resourceId: id,
        fingerprint: fingerprint("doc_task_update", actorUserId, input),
      }, (client) => this.executeTaskUpdate(client, id, actorUserId, input)),
    );
  }

  private async executeCreate(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: Parameters<typeof buildDraft>[0] & { containers: Array<{ containerNumber: string }> },
  ) {
    const { containers, ...bookingInput } = input;
    await assertMasters(client, bookingInput);
    const contacts = await loadContacts(client, contactIds(bookingInput));
    const draft = buildDraft(bookingInput, (contactId) => contacts.get(contactId));
    if (!draft.ok) {
      throw commandFailure({ statusCode: 400, message: draft.message });
    }
    await rejectBlankContainerNumbers(client, containers);
    try {
      await insertBooking(client, id, actorUserId, draft.next);
      for (const container of containers) {
        const containerId = randomUUID();
        await insertContainer(client, containerId, id, container.containerNumber);
        await insertTrackingState(client, containerId);
      }
    } catch (error) {
      throw mapWriteError(error);
    }
    const tasks = [];
    for (const task of newTasks()) {
      const taskId = randomUUID();
      await insertTask(client, taskId, id, task);
      await writeChanges(client, "doc_task_field_changes", "doc_task_id", taskId, taskCreateHistory(task), actorUserId, CREATE_REASON);
      tasks.push({ ...task, id: taskId, freightBookingId: id });
    }
    await writeChanges(client, "freight_booking_field_changes", "freight_booking_id", id, createHistory(draft.next), actorUserId, CREATE_REASON);
    const row = await readBooking(client, id);
    return { ...detail(row), tasks: tasks.map(taskBody) };
  }

  private async executeUpdate(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: DraftPatch & { version: number; reason: string },
  ) {
    const current = await lockBooking(client, id);
    if (current.status === "cancelled") {
      throw commandFailure(CANCELLED);
    }
    if (current.version !== input.version) {
      throw commandFailure(VERSION);
    }
    await assertMasters(client, {
      customerId: input.customerId ?? current.customerId,
      voyageId: input.voyageId ?? current.voyageId,
      shipperId: input.shipperId !== undefined ? input.shipperId : current.shipperId,
      consigneeId: input.consigneeId !== undefined ? input.consigneeId : current.consigneeId,
    });
    const ids = [
      input.customerContactId,
      input.shipperContactId,
      input.consigneeContactId,
      current.customerContact.id,
      current.shipperContact.id,
      current.consigneeContact.id,
    ].filter((value): value is string => typeof value === "string");
    const contacts = await loadContacts(client, ids);
    const draft = applyDraftPatch(fieldsOf(current), input, (contactId) => contacts.get(contactId));
    if (!draft.ok) {
      throw commandFailure({ statusCode: 400, message: draft.message });
    }
    const changes = draftChanges(fieldsOf(current), draft.next);
    if (changes.length > 0) {
      try {
        await updateBooking(client, id, current.version, draft.next);
      } catch (error) {
        throw mapWriteError(error);
      }
      await writeChanges(client, "freight_booking_field_changes", "freight_booking_id", id, changes, actorUserId, input.reason);
    }
    return detail(await readBooking(client, id));
  }

  private async executeCancel(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: { version: number; reason: string },
  ) {
    const current = await lockBooking(client, id);
    if (current.status === "cancelled") {
      throw commandFailure(ALREADY_CANCELLED);
    }
    if (current.version !== input.version) {
      throw commandFailure(VERSION);
    }
    const cancelledAt = new Date();
    await client.query(
      `UPDATE freight_bookings
       SET status = 'cancelled', cancel_reason = $2, cancelled_at = $3, cancelled_by_user_id = $4,
           version = version + 1, updated_at = $3
       WHERE id = $1 AND version = $5`,
      [id, input.reason, cancelledAt, actorUserId, current.version],
    );
    const changes: FieldChange[] = [
      { fieldName: "status", previousValue: "draft", newValue: "cancelled" },
      { fieldName: "cancelReason", previousValue: null, newValue: input.reason },
      { fieldName: "cancelledAt", previousValue: null, newValue: cancelledAt.toISOString() },
      { fieldName: "cancelledByUserId", previousValue: null, newValue: actorUserId },
    ];
    await writeChanges(client, "freight_booking_field_changes", "freight_booking_id", id, changes, actorUserId, input.reason);
    await client.query(
      `UPDATE containers
       SET claim_released_at = $2, updated_at = $2
       WHERE freight_booking_id = $1::uuid AND claim_released_at IS NULL`,
      [id, cancelledAt],
    );
    const tasks = await lockTasks(client, id);
    const cancelledTasks = [];
    for (const task of tasks) {
      const next = cancelTask(task);
      await client.query(
        `UPDATE doc_tasks SET status = 'cancelled', version = version + 1 WHERE id = $1`,
        [task.id],
      );
      await writeChanges(
        client,
        "doc_task_field_changes",
        "doc_task_id",
        task.id,
        taskChanges(task, next),
        actorUserId,
        input.reason,
      );
      cancelledTasks.push({ ...next, id: task.id, freightBookingId: id });
    }
    return { ...detail(await readBooking(client, id)), tasks: cancelledTasks.map(taskBody) };
  }

  private async executeTaskUpdate(
    client: pg.PoolClient,
    id: string,
    actorUserId: string,
    input: {
      version: number;
      reason: string;
      status: "pending" | "completed";
      completedOn?: string | null;
      documentNumber?: string | null;
      remarks?: string | null;
    },
  ) {
    const task = await lockTask(client, id);
    const booking = await client.query<{ status: string; version: number }>(
      `SELECT status::text AS status, version FROM freight_bookings WHERE id = $1`,
      [task.freightBookingId],
    );
    if (booking.rows[0]?.status === "cancelled" || task.status === "cancelled") {
      throw commandFailure(CANCELLED);
    }
    if (task.version !== input.version) {
      throw commandFailure(VERSION);
    }
    const next = applyTaskPatch(task, input, actorUserId, new Date().toISOString());
    try {
    await client.query(
      `UPDATE doc_tasks
       SET status = $2::doc_task_status, completed_on = $3::date, document_number = $4, remarks = $5,
           completed_at = $6, completed_by_user_id = $7, version = $8
       WHERE id = $1`,
      [id, next.status, next.completedOn, next.documentNumber, next.remarks, next.completedAt, next.completedByUserId, next.version],
    );
    } catch (error) {
      throw mapWriteError(error);
    }
    await writeChanges(client, "doc_task_field_changes", "doc_task_id", id, taskChanges(task, next), actorUserId, input.reason);
    const saved = await this.readTask(client, id);
    if (!saved) {
      throw commandFailure(TASK_NOT_FOUND);
    }
    return saved;
  }

  private async command<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CommandFailure) {
        throw commandHttpException(error);
      }
      throw error;
    }
  }

  private async readTasks(db: pg.Pool | pg.PoolClient, bookingId: string): Promise<TaskRow[]> {
    const rows = await db.query<TaskRow>(
      `${TASK_SELECT} WHERE freight_booking_id = $1 ORDER BY CASE task_type WHEN 'si' THEN 1 WHEN 'vgm' THEN 2 ELSE 3 END`,
      [bookingId],
    );
    return rows.rows.map(presentTask);
  }

  private async readTask(db: pg.Pool | pg.PoolClient, id: string): Promise<TaskRow | undefined> {
    const rows = await db.query<TaskRow>(`${TASK_SELECT} WHERE id = $1`, [id]);
    const task = rows.rows[0];
    return task ? presentTask(task) : undefined;
  }
}

const TASK_SELECT = `
  SELECT id, freight_booking_id AS "freightBookingId", task_type AS "taskType", status::text AS status,
         completed_on::text AS "completedOn", document_number AS "documentNumber", remarks,
         completed_at AS "completedAt", completed_by_user_id AS "completedByUserId", version
  FROM doc_tasks
`;

function fingerprint(operation: string, userId: string, payload: unknown): string {
  return createHash("sha256").update(canonicalJson({ operation, payload, userId: userId.toLowerCase() })).digest("hex");
}

function contactIds(input: {
  customerContactId?: string | null;
  shipperContactId?: string | null;
  consigneeContactId?: string | null;
}): string[] {
  return [input.customerContactId, input.shipperContactId, input.consigneeContactId].filter(
    (value): value is string => typeof value === "string",
  );
}

async function assertMasters(
  client: pg.PoolClient,
  input: { customerId: string; voyageId: string; shipperId?: string | null; consigneeId?: string | null },
): Promise<void> {
  await requireRow(client, "customers", input.customerId);
  await requireRow(client, "voyages", input.voyageId);
  if (input.shipperId) {
    await requireRow(client, "shippers", input.shipperId);
  }
  if (input.consigneeId) {
    await requireRow(client, "consignees", input.consigneeId);
  }
}

async function requireRow(client: pg.PoolClient, table: "customers" | "voyages" | "shippers" | "consignees", id: string): Promise<void> {
  const row = await client.query(`SELECT id FROM ${table} WHERE id = $1`, [id]);
  if (!row.rows[0]) {
    throw commandFailure(INVALID);
  }
}

async function loadContacts(client: pg.PoolClient, ids: string[]): Promise<Map<string, ContactRecord>> {
  const unique = [...new Set(ids)];
  const found = new Map<string, ContactRecord>();
  if (unique.length === 0) {
    return found;
  }
  const rows = await client.query<ContactRecord>(
    `SELECT id, parent_type AS "parentType", parent_id AS "parentId", contact_name AS "contactName", email, phone
     FROM contacts WHERE id = ANY($1::uuid[])`,
    [unique],
  );
  for (const row of rows.rows) {
    found.set(row.id, row);
  }
  return found;
}

async function rejectBlankContainerNumbers(
  client: pg.PoolClient,
  containers: Array<{ containerNumber: string }>,
): Promise<void> {
  for (const container of containers) {
    const normalized = await client.query<{ value: string }>(
      `SELECT normalize_container_number($1) AS value`,
      [container.containerNumber],
    );
    if (!normalized.rows[0]?.value) {
      throw commandFailure(INVALID);
    }
  }
}

async function insertContainer(
  client: pg.PoolClient,
  id: string,
  bookingId: string,
  containerNumber: string,
): Promise<void> {
  await client.query(
    `INSERT INTO containers (
       id, freight_booking_id, container_number_original, container_number_normalized
     ) VALUES (
       $1::uuid, $2::uuid, $3, normalize_container_number($3)
     )`,
    [id, bookingId, containerNumber],
  );
}

async function insertTrackingState(client: pg.PoolClient, containerId: string): Promise<void> {
  await client.query(
    `INSERT INTO container_tracking_states (container_id) VALUES ($1::uuid)`,
    [containerId],
  );
}

async function insertBooking(client: pg.PoolClient, id: string, actorUserId: string, fields: BookingFields): Promise<void> {
  await client.query(
    `INSERT INTO freight_bookings (
       id, booking_number, status, customer_id, shipper_id, consignee_id, voyage_id,
       customer_contact_id, customer_contact_name, customer_contact_email, customer_contact_phone,
       shipper_contact_id, shipper_contact_name, shipper_contact_email, shipper_contact_phone,
       consignee_contact_id, consignee_contact_name, consignee_contact_email, consignee_contact_phone,
       created_by_user_id
     ) VALUES (
       $1, $2, 'draft', $3, $4, $5, $6,
       $7, $8, $9, $10,
       $11, $12, $13, $14,
       $15, $16, $17, $18,
       $19
     )`,
    [
      id,
      fields.bookingNumber,
      fields.customerId,
      fields.shipperId,
      fields.consigneeId,
      fields.voyageId,
      fields.customerContact.id,
      fields.customerContact.name,
      fields.customerContact.email,
      fields.customerContact.phone,
      fields.shipperContact.id,
      fields.shipperContact.name,
      fields.shipperContact.email,
      fields.shipperContact.phone,
      fields.consigneeContact.id,
      fields.consigneeContact.name,
      fields.consigneeContact.email,
      fields.consigneeContact.phone,
      actorUserId,
    ],
  );
}

async function updateBooking(client: pg.PoolClient, id: string, version: number, fields: BookingFields): Promise<void> {
  const result = await client.query(
    `UPDATE freight_bookings
     SET booking_number = $2, customer_id = $3, shipper_id = $4, consignee_id = $5, voyage_id = $6,
         customer_contact_id = $7, customer_contact_name = $8, customer_contact_email = $9, customer_contact_phone = $10,
         shipper_contact_id = $11, shipper_contact_name = $12, shipper_contact_email = $13, shipper_contact_phone = $14,
         consignee_contact_id = $15, consignee_contact_name = $16, consignee_contact_email = $17, consignee_contact_phone = $18,
         version = version + 1, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND version = $19 AND status = 'draft'`,
    [
      id,
      fields.bookingNumber,
      fields.customerId,
      fields.shipperId,
      fields.consigneeId,
      fields.voyageId,
      fields.customerContact.id,
      fields.customerContact.name,
      fields.customerContact.email,
      fields.customerContact.phone,
      fields.shipperContact.id,
      fields.shipperContact.name,
      fields.shipperContact.email,
      fields.shipperContact.phone,
      fields.consigneeContact.id,
      fields.consigneeContact.name,
      fields.consigneeContact.email,
      fields.consigneeContact.phone,
      version,
    ],
  );
  if (result.rowCount !== 1) {
    throw commandFailure(VERSION);
  }
}

async function insertTask(client: pg.PoolClient, id: string, bookingId: string, task: TaskState): Promise<void> {
  await client.query(
    `INSERT INTO doc_tasks (id, freight_booking_id, task_type, status, version)
     VALUES ($1, $2, $3::doc_task_type, 'pending', 1)`,
    [id, bookingId, task.taskType],
  );
}

async function writeChanges(
  client: pg.PoolClient,
  table: "freight_booking_field_changes" | "doc_task_field_changes",
  parentColumn: "freight_booking_id" | "doc_task_id",
  parentId: string,
  changes: FieldChange[],
  actorUserId: string,
  reason: string,
): Promise<void> {
  for (const change of changes) {
    await client.query(
      `INSERT INTO ${table} (id, ${parentColumn}, field_name, previous_value, new_value, actor_user_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), parentId, change.fieldName, change.previousValue, change.newValue, actorUserId, reason],
    );
  }
}

async function lockBooking(client: pg.PoolClient, id: string): Promise<BookingRow> {
  const row = await client.query<BookingRow>(`${BOOKING_SELECT} WHERE b.id = $1 FOR UPDATE OF b`, [id]);
  const booking = row.rows[0];
  if (!booking) {
    throw commandFailure(NOT_FOUND);
  }
  return present(booking);
}

async function readBooking(client: pg.PoolClient, id: string): Promise<BookingRow> {
  const row = await client.query<BookingRow>(`${BOOKING_SELECT} WHERE b.id = $1`, [id]);
  const booking = row.rows[0];
  if (!booking) {
    throw commandFailure(NOT_FOUND);
  }
  return present(booking);
}

async function lockTasks(client: pg.PoolClient, bookingId: string): Promise<TaskRow[]> {
  const rows = await client.query<TaskRow>(
    `${TASK_SELECT} WHERE freight_booking_id = $1 ORDER BY task_type FOR UPDATE`,
    [bookingId],
  );
  return rows.rows.map(presentTask);
}

async function lockTask(client: pg.PoolClient, id: string): Promise<TaskRow> {
  const rows = await client.query<TaskRow>(`${TASK_SELECT} WHERE id = $1 FOR UPDATE`, [id]);
  const task = rows.rows[0];
  if (!task) {
    throw commandFailure(TASK_NOT_FOUND);
  }
  return presentTask(task);
}

function constraintName(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "constraint" in error && typeof error.constraint === "string") {
    return error.constraint;
  }
  return undefined;
}

function mapWriteError(error: unknown): unknown {
  if (isPgError(error, "23505")) {
    return commandFailure(constraintName(error) === "containers_held_claim_key" ? CLAIM_HELD : NUMBER_USED);
  }
  if (isPgError(error, "23503") || isPgError(error, "23514") || isPgError(error, "22007")) {
    return commandFailure(INVALID);
  }
  return error;
}

function present(row: BookingRow): BookingRow {
  return {
    ...row,
    cancelledAt: iso(row.cancelledAt),
    createdAt: iso(row.createdAt) ?? "",
    updatedAt: iso(row.updatedAt) ?? "",
    customerContact: snapshot(row, "customer"),
    shipperContact: snapshot(row, "shipper"),
    consigneeContact: snapshot(row, "consignee"),
  };
}

function snapshot(row: BookingRow, party: "customer" | "shipper" | "consignee"): ContactSnapshot {
  const source = row as unknown as Record<string, string | null>;
  return {
    id: source[`${party}ContactId`] ?? null,
    name: source[`${party}ContactName`] ?? null,
    email: source[`${party}ContactEmail`] ?? null,
    phone: source[`${party}ContactPhone`] ?? null,
  };
}

function presentTask(row: TaskRow): TaskRow {
  return { ...row, completedAt: iso(row.completedAt), status: row.status, taskType: row.taskType as TaskType };
}

function iso(value: Date | string | null): string | null {
  if (value == null) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function fieldsOf(row: BookingRow): BookingFields {
  return {
    bookingNumber: row.bookingNumber,
    customerId: row.customerId,
    shipperId: row.shipperId,
    consigneeId: row.consigneeId,
    voyageId: row.voyageId,
    customerContact: row.customerContact,
    shipperContact: row.shipperContact,
    consigneeContact: row.consigneeContact,
  };
}

function detail(row: BookingRow) {
  return {
    id: row.id,
    bookingNumber: row.bookingNumber,
    status: row.status,
    version: row.version,
    customerId: row.customerId,
    customerCode: row.customerCode,
    customerCompanyName: row.customerCompanyName,
    voyageId: row.voyageId,
    voyageNumber: row.voyageNumber,
    shipperId: row.shipperId,
    shipperCode: row.shipperCode,
    shipperCompanyName: row.shipperCompanyName,
    consigneeId: row.consigneeId,
    consigneeCode: row.consigneeCode,
    consigneeCompanyName: row.consigneeCompanyName,
    customerContactId: row.customerContact.id,
    customerContactName: row.customerContact.name,
    customerContactEmail: row.customerContact.email,
    customerContactPhone: row.customerContact.phone,
    shipperContactId: row.shipperContact.id,
    shipperContactName: row.shipperContact.name,
    shipperContactEmail: row.shipperContact.email,
    shipperContactPhone: row.shipperContact.phone,
    consigneeContactId: row.consigneeContact.id,
    consigneeContactName: row.consigneeContact.name,
    consigneeContactEmail: row.consigneeContact.email,
    consigneeContactPhone: row.consigneeContact.phone,
    cancelReason: row.cancelReason,
    cancelledAt: row.cancelledAt,
    cancelledByUserId: row.cancelledByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function listItem(row: BookingRow) {
  return {
    id: row.id,
    bookingNumber: row.bookingNumber,
    status: row.status,
    version: row.version,
    customerCode: row.customerCode,
    customerCompanyName: row.customerCompanyName,
    voyageNumber: row.voyageNumber,
    createdAt: row.createdAt,
  };
}

function taskBody(task: TaskRow) {
  return {
    id: task.id,
    freightBookingId: task.freightBookingId,
    taskType: task.taskType,
    status: task.status,
    version: task.version,
    completedOn: task.completedOn,
    documentNumber: task.documentNumber,
    remarks: task.remarks,
    completedAt: task.completedAt,
    completedByUserId: task.completedByUserId,
  };
}

export function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? "";
  if (key.length < 1 || key.length > 255) {
    throw new BadRequestException(INVALID);
  }
  return key;
}
