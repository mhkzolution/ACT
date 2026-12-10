import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "../spare-space/reserve.fingerprint";

const jsonValue: z.ZodType = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(jsonValue),
    z.record(z.string(), jsonValue),
  ]),
);

const occurredAt = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return false;
  }
  return !Number.isNaN(new Date(value).getTime());
});

export const createTrackingEventSchema = z.object({
  containerId: z.string().uuid(),
  occurredAt,
  payload: z.record(z.string(), jsonValue),
}).strict();

export type CreateTrackingEventInput = z.infer<typeof createTrackingEventSchema>;

export function trackingEventFingerprint(input: {
  userId: string;
  containerId: string;
  occurredAt: string;
  payload: CreateTrackingEventInput["payload"];
}): string {
  return createHash("sha256").update(canonicalJson({
    containerId: input.containerId.toLowerCase(),
    occurredAt: input.occurredAt,
    operation: "tracking_event_create",
    payload: input.payload,
    source: "manual",
    userId: input.userId.toLowerCase(),
  })).digest("hex");
}
