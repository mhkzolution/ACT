import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cancelFingerprint, canonicalJson, confirmFingerprint, duplicateReserveLine, releaseFingerprint, reserveFingerprint } from "./reserve.fingerprint";

const userId = "AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE";
const bookingId = "11111111-2222-4333-8444-555555555555";
const poolId = "66666666-7777-4888-8999-AAAAAAAAAAAA";
const voyageA = "BBBBBBBB-CCCC-4DDD-8EEE-FFFFFFFFFFFF";
const voyageB = "CCCCCCCC-DDDD-4EEE-8FFF-000000000000";

describe("reserve fingerprint", () => {
  it("hashes a sorted document and treats reordered lines as the same request", () => {
    const first = reserveFingerprint({
      userId,
      resourceId: bookingId,
      monthlyPoolId: poolId,
      lines: [
        { voyageId: voyageB, containerType: "40HC", quantity: 15 },
        { voyageId: voyageA, containerType: "20GP", quantity: 10 },
      ],
    });
    const second = reserveFingerprint({
      userId: userId.toLowerCase(),
      resourceId: bookingId.toLowerCase(),
      monthlyPoolId: poolId.toLowerCase(),
      lines: [
        { voyageId: voyageA.toLowerCase(), containerType: "20GP", quantity: 10 },
        { voyageId: voyageB.toLowerCase(), containerType: "40HC", quantity: 15 },
      ],
    });
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps omitted keys and JSON null as different hashes", () => {
    expect(canonicalJson({ monthlyPoolId: poolId })).not.toBe(canonicalJson({ monthlyPoolId: poolId, note: null }));
  });

  it("changes the hash when the operation, user, resource, or quantity changes", () => {
    const base = reserveFingerprint({
      userId,
      resourceId: bookingId,
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 10 }],
    });
    expect(reserveFingerprint({
      userId: "99999999-9999-4999-8999-999999999999",
      resourceId: bookingId,
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 10 }],
    })).not.toBe(base);
    expect(reserveFingerprint({
      userId,
      resourceId: "99999999-9999-4999-8999-999999999999",
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 10 }],
    })).not.toBe(base);
    expect(reserveFingerprint({
      userId,
      resourceId: bookingId,
      monthlyPoolId: poolId,
      lines: [{ voyageId: voyageA, containerType: "20GP", quantity: 11 }],
    })).not.toBe(base);
  });

  it("rejects a repeated voyage and container type before a fingerprint is stored", () => {
    expect(duplicateReserveLine([
      { voyageId: voyageA, containerType: "20GP" },
      { voyageId: voyageA.toLowerCase(), containerType: "20GP" },
    ])).toBe(true);
    expect(duplicateReserveLine([
      { voyageId: voyageA, containerType: "20GP" },
      { voyageId: voyageA, containerType: "40DC" },
    ])).toBe(false);
  });

  it("hashes an empty Confirm payload and keeps it distinct from Reserve", () => {
    const first = confirmFingerprint({ userId, resourceId: bookingId });
    const second = confirmFingerprint({ userId: userId.toLowerCase(), resourceId: bookingId.toLowerCase() });
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(confirmFingerprint({
      userId: "99999999-9999-4999-8999-999999999999",
      resourceId: bookingId,
    }));
    expect(first).toBe(createHash("sha256").update(canonicalJson({
      operation: "confirm",
      payload: {},
      resourceId: bookingId.toLowerCase(),
      userId: userId.toLowerCase(),
    })).digest("hex"));
    expect(canonicalJson({})).not.toBe(canonicalJson({ note: null }));
  });

  it("hashes an empty Release payload and keeps it distinct from Confirm", () => {
    const allocationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const first = releaseFingerprint({ userId, resourceId: allocationId });
    const second = releaseFingerprint({ userId: userId.toLowerCase(), resourceId: allocationId.toLowerCase() });
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).toBe(createHash("sha256").update(canonicalJson({
      operation: "release",
      payload: {},
      resourceId: allocationId,
      userId: userId.toLowerCase(),
    })).digest("hex"));
    expect(first).not.toBe(confirmFingerprint({ userId, resourceId: allocationId }));
  });

  it("hashes a Cancel reason and keeps a different reason distinct", () => {
    const first = cancelFingerprint({ userId, resourceId: bookingId, reason: "Customer stopped" });
    const second = cancelFingerprint({
      userId: userId.toLowerCase(),
      resourceId: bookingId.toLowerCase(),
      reason: "Customer stopped",
    });
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).toBe(createHash("sha256").update(canonicalJson({
      operation: "spare_booking_cancel",
      payload: { reason: "Customer stopped" },
      resourceId: bookingId.toLowerCase(),
      userId: userId.toLowerCase(),
    })).digest("hex"));
    expect(first).not.toBe(cancelFingerprint({ userId, resourceId: bookingId, reason: "Another reason" }));
    expect(first).not.toBe(confirmFingerprint({ userId, resourceId: bookingId }));
  });

  it("uses SHA-256 of the canonical JSON", () => {
    const lines = [{ voyageId: voyageA.toLowerCase(), containerType: "20GP", quantity: 10 }];
    const document = canonicalJson({
      operation: "reserve",
      payload: {
        lines: [{ containerType: "20GP", quantity: 10, voyageId: voyageA.toLowerCase() }],
        monthlyPoolId: poolId.toLowerCase(),
      },
      resourceId: bookingId.toLowerCase(),
      userId: userId.toLowerCase(),
    });
    expect(reserveFingerprint({
      userId,
      resourceId: bookingId,
      monthlyPoolId: poolId,
      lines,
    })).toBe(createHash("sha256").update(document).digest("hex"));
  });
});
