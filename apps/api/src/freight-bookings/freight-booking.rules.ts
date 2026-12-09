export const TASK_TYPES = ["si", "vgm", "bl"] as const;
export const CREATE_REASON = "Created";
export const CONTACT_MISMATCH = "Contact does not belong to the selected master";

export type TaskType = (typeof TASK_TYPES)[number];
export type PartySlot = "customer" | "shipper" | "consignee";

export type ContactSnapshot = {
  id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
};

export type ContactRecord = {
  id: string;
  parentType: PartySlot;
  parentId: string;
  contactName: string;
  email: string | null;
  phone: string | null;
};

export type BookingFields = {
  bookingNumber: string | null;
  customerId: string;
  shipperId: string | null;
  consigneeId: string | null;
  voyageId: string;
  customerContact: ContactSnapshot;
  shipperContact: ContactSnapshot;
  consigneeContact: ContactSnapshot;
};

export type DraftPatch = {
  bookingNumber?: string | null;
  customerId?: string;
  shipperId?: string | null;
  consigneeId?: string | null;
  voyageId?: string;
  customerContactId?: string | null;
  shipperContactId?: string | null;
  consigneeContactId?: string | null;
};

export type FieldChange = {
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
};

export type TaskState = {
  taskType: TaskType;
  status: "pending" | "completed" | "cancelled";
  completedOn: string | null;
  documentNumber: string | null;
  remarks: string | null;
  completedAt: string | null;
  completedByUserId: string | null;
  version: number;
};

const SLOTS: Array<{
  party: PartySlot;
  parent: "customerId" | "shipperId" | "consigneeId";
  contact: "customerContact" | "shipperContact" | "consigneeContact";
  patch: "customerContactId" | "shipperContactId" | "consigneeContactId";
}> = [
  { party: "customer", parent: "customerId", contact: "customerContact", patch: "customerContactId" },
  { party: "shipper", parent: "shipperId", contact: "shipperContact", patch: "shipperContactId" },
  { party: "consignee", parent: "consigneeId", contact: "consigneeContact", patch: "consigneeContactId" },
];

export function normalizeBookingNumber(value: string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function emptyContact(): ContactSnapshot {
  return { id: null, name: null, email: null, phone: null };
}

export function snapshotFromContact(contact: ContactRecord): ContactSnapshot {
  return {
    id: contact.id,
    name: contact.contactName,
    email: contact.email,
    phone: contact.phone,
  };
}

export function buildDraft(
  input: {
    customerId: string;
    voyageId: string;
    bookingNumber?: string | null;
    shipperId?: string | null;
    consigneeId?: string | null;
    customerContactId?: string | null;
    shipperContactId?: string | null;
    consigneeContactId?: string | null;
  },
  lookup: (id: string) => ContactRecord | undefined,
): { ok: true; next: BookingFields } | { ok: false; message: typeof CONTACT_MISMATCH } {
  return applyDraftPatch(
    {
      bookingNumber: normalizeBookingNumber(input.bookingNumber),
      customerId: input.customerId,
      voyageId: input.voyageId,
      shipperId: input.shipperId ?? null,
      consigneeId: input.consigneeId ?? null,
      customerContact: emptyContact(),
      shipperContact: emptyContact(),
      consigneeContact: emptyContact(),
    },
    {
      customerContactId: input.customerContactId ?? null,
      shipperContactId: input.shipperContactId ?? null,
      consigneeContactId: input.consigneeContactId ?? null,
    },
    lookup,
  );
}

export function applyDraftPatch(
  current: BookingFields,
  patch: DraftPatch,
  lookup: (id: string) => ContactRecord | undefined,
): { ok: true; next: BookingFields } | { ok: false; message: typeof CONTACT_MISMATCH } {
  const next: BookingFields = {
    bookingNumber:
      patch.bookingNumber !== undefined ? normalizeBookingNumber(patch.bookingNumber) : current.bookingNumber,
    customerId: patch.customerId ?? current.customerId,
    voyageId: patch.voyageId ?? current.voyageId,
    shipperId: patch.shipperId !== undefined ? patch.shipperId : current.shipperId,
    consigneeId: patch.consigneeId !== undefined ? patch.consigneeId : current.consigneeId,
    customerContact: { ...current.customerContact },
    shipperContact: { ...current.shipperContact },
    consigneeContact: { ...current.consigneeContact },
  };
  for (const slot of SLOTS) {
    const parentId = next[slot.parent];
    const explicit = patch[slot.patch];
    if (parentId === null) {
      if (typeof explicit === "string") {
        return { ok: false, message: CONTACT_MISMATCH };
      }
      next[slot.contact] = emptyContact();
      continue;
    }
    if (explicit === null) {
      next[slot.contact] = emptyContact();
      continue;
    }
    if (explicit === undefined) {
      const currentContact = current[slot.contact];
      if (!currentContact.id) {
        next[slot.contact] = emptyContact();
        continue;
      }
      const contact = lookup(currentContact.id);
      if (!contact || contact.parentType !== slot.party || contact.parentId !== parentId) {
        next[slot.contact] = emptyContact();
        continue;
      }
      next[slot.contact] = currentContact;
      continue;
    }
    const contact = lookup(explicit);
    if (!contact || contact.parentType !== slot.party || contact.parentId !== parentId) {
      return { ok: false, message: CONTACT_MISMATCH };
    }
    next[slot.contact] = snapshotFromContact(contact);
  }
  return { ok: true, next };
}

export function createHistory(next: BookingFields): FieldChange[] {
  const changes: FieldChange[] = [{ fieldName: "status", previousValue: null, newValue: "draft" }];
  pushStored(changes, "bookingNumber", next.bookingNumber);
  pushStored(changes, "customerId", next.customerId);
  pushStored(changes, "voyageId", next.voyageId);
  pushStored(changes, "shipperId", next.shipperId);
  pushStored(changes, "consigneeId", next.consigneeId);
  for (const slot of SLOTS) {
    pushContact(changes, slot.party, next[slot.contact]);
  }
  return changes;
}

export function draftChanges(previous: BookingFields, next: BookingFields): FieldChange[] {
  const changes: FieldChange[] = [];
  pushDiff(changes, "bookingNumber", previous.bookingNumber, next.bookingNumber);
  pushDiff(changes, "customerId", previous.customerId, next.customerId);
  pushDiff(changes, "voyageId", previous.voyageId, next.voyageId);
  pushDiff(changes, "shipperId", previous.shipperId, next.shipperId);
  pushDiff(changes, "consigneeId", previous.consigneeId, next.consigneeId);
  for (const slot of SLOTS) {
    const before = previous[slot.contact];
    const after = next[slot.contact];
    pushDiff(changes, `${slot.party}ContactId`, before.id, after.id);
    pushDiff(changes, `${slot.party}ContactName`, before.name, after.name);
    pushDiff(changes, `${slot.party}ContactEmail`, before.email, after.email);
    pushDiff(changes, `${slot.party}ContactPhone`, before.phone, after.phone);
  }
  return changes;
}

export function newTasks(): TaskState[] {
  return TASK_TYPES.map((taskType) => ({
    taskType,
    status: "pending",
    completedOn: null,
    documentNumber: null,
    remarks: null,
    completedAt: null,
    completedByUserId: null,
    version: 1,
  }));
}

export function taskCreateHistory(task: TaskState): FieldChange[] {
  return [
    { fieldName: "taskType", previousValue: null, newValue: task.taskType },
    { fieldName: "status", previousValue: null, newValue: task.status },
  ];
}

export function applyTaskPatch(
  current: TaskState,
  patch: {
    status: "pending" | "completed";
    completedOn?: string | null;
    documentNumber?: string | null;
    remarks?: string | null;
  },
  actorUserId: string,
  completedAt: string,
): TaskState {
  const next: TaskState = {
    ...current,
    status: patch.status,
    version: current.version + 1,
  };
  if (patch.completedOn !== undefined) {
    next.completedOn = patch.completedOn;
  }
  if (patch.documentNumber !== undefined) {
    next.documentNumber = normalizeBookingNumber(patch.documentNumber);
  }
  if (patch.remarks !== undefined) {
    next.remarks = normalizeBookingNumber(patch.remarks);
  }
  if (patch.status === "completed" && current.status !== "completed") {
    next.completedAt = completedAt;
    next.completedByUserId = actorUserId;
  }
  if (patch.status === "pending") {
    next.completedAt = null;
    next.completedByUserId = null;
  }
  return next;
}

export function taskChanges(previous: TaskState, next: TaskState): FieldChange[] {
  const changes: FieldChange[] = [];
  pushDiff(changes, "status", previous.status, next.status);
  pushDiff(changes, "completedOn", previous.completedOn, next.completedOn);
  pushDiff(changes, "documentNumber", previous.documentNumber, next.documentNumber);
  pushDiff(changes, "remarks", previous.remarks, next.remarks);
  pushDiff(changes, "completedAt", previous.completedAt, next.completedAt);
  pushDiff(changes, "completedByUserId", previous.completedByUserId, next.completedByUserId);
  return changes;
}

export function cancelTask(task: TaskState): TaskState {
  return { ...task, status: "cancelled", version: task.version + 1 };
}

export function parseFreightListQuery(input: {
  q?: string;
  status?: string;
  page?: string;
  limit?: string;
}): { ok: true; q: string | null; status: "draft" | "cancelled" | null; page: number; limit: number } | { ok: false } {
  const q = input.q?.trim() ?? "";
  if (q.length > 200) {
    return { ok: false };
  }
  if (input.status !== undefined && input.status !== "draft" && input.status !== "cancelled") {
    return { ok: false };
  }
  const page = input.page === undefined ? 1 : Number(input.page);
  const limit = input.limit === undefined ? 20 : Number(input.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return { ok: false };
  }
  return { ok: true, q: q.length === 0 ? null : q, status: input.status ?? null, page, limit };
}

export function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function pushStored(changes: FieldChange[], fieldName: string, value: string | null): void {
  if (value !== null) {
    changes.push({ fieldName, previousValue: null, newValue: value });
  }
}

function pushContact(changes: FieldChange[], party: PartySlot, contact: ContactSnapshot): void {
  pushStored(changes, `${party}ContactId`, contact.id);
  pushStored(changes, `${party}ContactName`, contact.name);
  pushStored(changes, `${party}ContactEmail`, contact.email);
  pushStored(changes, `${party}ContactPhone`, contact.phone);
}

function pushDiff(changes: FieldChange[], fieldName: string, previousValue: string | null, newValue: string | null): void {
  if (previousValue !== newValue) {
    changes.push({ fieldName, previousValue, newValue });
  }
}
