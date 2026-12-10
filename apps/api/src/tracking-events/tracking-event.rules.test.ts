import { describe, expect, it } from "vitest";
import { createTrackingEventSchema, trackingEventFingerprint } from "./tracking-event.rules";

const containerId = "11111111-1111-4111-8111-111111111111";
const occurredAt = "2026-12-10T07:00:00.000Z";

describe("createTrackingEventSchema", () => {
  it("accepts the approved fields", () => {
    const parsed = createTrackingEventSchema.safeParse({
      containerId,
      occurredAt,
      payload: { location: "Laem Chabang", nested: { ok: true } },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an unexpected source, a non-object payload, and a date that is not an instant", () => {
    expect(createTrackingEventSchema.safeParse({
      containerId,
      occurredAt,
      payload: { note: "gate" },
      source: "external",
    }).success).toBe(false);
    expect(createTrackingEventSchema.safeParse({
      containerId,
      occurredAt,
      payload: ["not", "an", "object"],
    }).success).toBe(false);
    expect(createTrackingEventSchema.safeParse({
      containerId,
      occurredAt: "2026-12-10",
      payload: {},
    }).success).toBe(false);
    expect(createTrackingEventSchema.safeParse({
      containerId: "not-a-uuid",
      occurredAt,
      payload: {},
    }).success).toBe(false);
  });
});

describe("trackingEventFingerprint", () => {
  it("includes the approved fields and excludes the generated event id", () => {
    const first = trackingEventFingerprint({
      userId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
      containerId,
      occurredAt,
      payload: { note: "gate" },
    });
    const second = trackingEventFingerprint({
      userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      containerId: containerId.toUpperCase(),
      occurredAt,
      payload: { note: "gate" },
    });
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(trackingEventFingerprint({
      userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      containerId,
      occurredAt,
      payload: { note: "other" },
    })).not.toBe(first);
  });
});
