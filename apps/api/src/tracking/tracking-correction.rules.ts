import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "../spare-space/reserve.fingerprint";

export const TRACKING_STATUSES = [
  "Pending",
  "Empty Picked Up",
  "Gate In",
  "Loaded",
  "In Transit",
  "Transshipment",
  "Arrived",
  "Discharged",
  "Gate Out",
  "Empty Returned",
  "Completed",
] as const;

const instant = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return false;
  }
  return !Number.isNaN(new Date(value).getTime());
});

export const correctionSchema = z.object({
  version: z.number().int().min(1),
  reason: z.string().refine((value) => value.trim().length > 0),
  eta: instant.nullable().optional(),
  trackingStatus: z.enum(TRACKING_STATUSES).nullable().optional(),
  vesselId: z.string().uuid().nullable().optional(),
  voyageId: z.string().uuid().nullable().optional(),
  locationText: z.string().nullable().optional(),
}).strict();

export type CorrectionInput = z.infer<typeof correctionSchema>;

export function correctionFingerprint(input: {
  userId: string;
  containerId: string;
  body: CorrectionInput;
}): string {
  return createHash("sha256").update(canonicalJson({
    operation: "tracking_manual_update",
    resourceId: input.containerId.toLowerCase(),
    userId: input.userId.toLowerCase(),
    payload: {
      version: input.body.version,
      reason: input.body.reason.trim(),
      eta: input.body.eta,
      trackingStatus: input.body.trackingStatus,
      vesselId: input.body.vesselId?.toLowerCase() ?? input.body.vesselId,
      voyageId: input.body.voyageId?.toLowerCase() ?? input.body.voyageId,
      locationText: input.body.locationText,
    },
  })).digest("hex");
}
