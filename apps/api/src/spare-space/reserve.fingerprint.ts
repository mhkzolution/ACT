import { createHash } from "node:crypto";

export type ReserveLine = {
  voyageId: string;
  containerType: string;
  quantity: number;
};

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function confirmFingerprint(input: { userId: string; resourceId: string }): string {
  return emptyCommandFingerprint("confirm", input);
}

export function releaseFingerprint(input: { userId: string; resourceId: string }): string {
  return emptyCommandFingerprint("release", input);
}

export function actualBookingLinkFingerprint(input: { userId: string; resourceId: string; actualBookingId: string }): string {
  return createHash("sha256").update(canonicalJson({
    operation: "actual_booking_link",
    payload: { actualBookingId: input.actualBookingId.toLowerCase() },
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}

export function actualBookingCancelFingerprint(input: { userId: string; resourceId: string; reason: string }): string {
  return createHash("sha256").update(canonicalJson({
    operation: "actual_booking_cancel",
    payload: { reason: input.reason },
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}

export function actualBookingReduceFingerprint(input: {
  userId: string;
  resourceId: string;
  newQuantity: number;
  reason: string;
  version: number;
  confirmZero: boolean;
}): string {
  return createHash("sha256").update(canonicalJson({
    operation: "actual_booking_reduce",
    payload: {
      confirmZero: input.confirmZero,
      newQuantity: input.newQuantity,
      reason: input.reason,
      version: input.version,
    },
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}

export function actualBookingUpdateFingerprint(input: {
  userId: string;
  resourceId: string;
  containerType: string;
  quantity: number;
}): string {
  return createHash("sha256").update(canonicalJson({
    operation: "actual_booking_update",
    payload: { containerType: input.containerType, quantity: input.quantity },
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}

export function cancelFingerprint(input: { userId: string; resourceId: string; reason: string }): string {
  return createHash("sha256").update(canonicalJson({
    operation: "spare_booking_cancel",
    payload: { reason: input.reason },
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}

function emptyCommandFingerprint(operation: "confirm" | "release", input: { userId: string; resourceId: string }): string {
  return createHash("sha256").update(canonicalJson({
    operation,
    payload: {},
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}

export function reserveFingerprint(input: {
  userId: string;
  resourceId: string;
  monthlyPoolId: string;
  lines: readonly ReserveLine[];
}): string {
  const lines = [...input.lines].sort((left, right) => {
    const voyage = left.voyageId.toLowerCase().localeCompare(right.voyageId.toLowerCase());
    if (voyage !== 0) {
      return voyage;
    }
    return left.containerType.localeCompare(right.containerType);
  });
  const document = {
    operation: "reserve",
    payload: {
      lines: lines.map((line) => ({
        containerType: line.containerType,
        quantity: line.quantity,
        voyageId: line.voyageId.toLowerCase(),
      })),
      monthlyPoolId: input.monthlyPoolId.toLowerCase(),
    },
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  };
  return createHash("sha256").update(canonicalJson(document)).digest("hex");
}

export function duplicateReserveLine(lines: readonly { voyageId: string; containerType: string }[]): boolean {
  const seen = new Set<string>();
  for (const line of lines) {
    const key = `${line.voyageId.toLowerCase()}|${line.containerType}`;
    if (seen.has(key)) {
      return true;
    }
    seen.add(key);
  }
  return false;
}

export function voyageReplacementFingerprint(input: {
  userId: string;
  resourceId: string;
  targetVoyageId: string;
  reason: string;
  version: number;
}): string {
  return createHash("sha256").update(canonicalJson({
    operation: "voyage_replacement",
    payload: {
      reason: input.reason,
      targetVoyageId: input.targetVoyageId.toLowerCase(),
      version: input.version,
    },
    resourceId: input.resourceId.toLowerCase(),
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}

export function idempotencyScope(userId: string, operation: string, key: string): string {
  return `${userId.toLowerCase()}:${operation}:${key}`;
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new Error("canonical JSON accepts integers only");
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (typeof value === "object") {
    const entries = Object.entries(value).filter((entry) => entry[1] !== undefined);
    entries.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
    return Object.fromEntries(entries.map(([key, item]) => [key, canonicalize(item)]));
  }
  throw new Error("canonical JSON value is unsupported");
}
