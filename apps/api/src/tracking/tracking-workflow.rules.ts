import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "../spare-space/reserve.fingerprint";
import { TRACKING_SITUATIONS } from "./tracking-effects";

const instant = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return false;
  }
  return !Number.isNaN(new Date(value).getTime());
});

const snapshotStatus = z.enum([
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
]);

export const approveSchema = z.object({
  proposalVersionId: z.string().uuid(),
  version: z.number().int().nonnegative(),
  reason: z.string().trim().min(1),
}).strict();

export const rejectSchema = z.object({
  reason: z.string().trim().min(1),
}).strict();

export const bulkApproveSchema = z.object({
  items: z.array(z.object({
    proposalId: z.string().uuid(),
    proposalVersionId: z.string().uuid(),
    version: z.number().int().nonnegative(),
    reason: z.string().trim().min(1),
  }).strict()).min(1),
}).strict();

export const correctedProposalSchema = z.object({
  eta: instant.nullable().optional(),
  trackingStatus: snapshotStatus.nullable().optional(),
  locationText: z.string().nullable().optional(),
  vesselId: z.string().uuid().nullable().optional(),
  voyageId: z.string().uuid().nullable().optional(),
}).strict();

export const emailSettingSchema = z.object({
  situation: z.enum(TRACKING_SITUATIONS),
  emailEnabled: z.boolean(),
}).strict();

export type ApproveInput = z.infer<typeof approveSchema>;
export type RejectInput = z.infer<typeof rejectSchema>;
export type BulkApproveInput = z.infer<typeof bulkApproveSchema>;
export type CorrectedProposalInput = z.infer<typeof correctedProposalSchema>;
export type EmailSettingInput = z.infer<typeof emailSettingSchema>;

export function approveFingerprint(input: { userId: string; proposalId: string; body: ApproveInput }): string {
  return digest({
    operation: "tracking_proposal_approve",
    userId: input.userId.toLowerCase(),
    proposalId: input.proposalId.toLowerCase(),
    proposalVersionId: input.body.proposalVersionId.toLowerCase(),
    version: input.body.version,
    reason: input.body.reason.trim(),
  });
}

export function rejectFingerprint(input: { userId: string; proposalId: string; body: RejectInput }): string {
  return digest({
    operation: "tracking_proposal_reject",
    userId: input.userId.toLowerCase(),
    proposalId: input.proposalId.toLowerCase(),
    reason: input.body.reason.trim(),
  });
}

export function bulkFingerprint(input: { userId: string; body: BulkApproveInput }): string {
  return digest({
    operation: "tracking_proposal_bulk_approve",
    userId: input.userId.toLowerCase(),
    items: input.body.items.map((item) => ({
      proposalId: item.proposalId.toLowerCase(),
      proposalVersionId: item.proposalVersionId.toLowerCase(),
      version: item.version,
      reason: item.reason.trim(),
    })),
  });
}

export function correctedFingerprint(input: { userId: string; eventId: string; body: CorrectedProposalInput }): string {
  return digest({
    operation: "tracking_proposal_correct",
    userId: input.userId.toLowerCase(),
    eventId: input.eventId.toLowerCase(),
    eta: input.body.eta ?? null,
    trackingStatus: input.body.trackingStatus ?? null,
    locationText: input.body.locationText ?? null,
    vesselId: input.body.vesselId?.toLowerCase() ?? null,
    voyageId: input.body.voyageId?.toLowerCase() ?? null,
  });
}

export function reprocessFingerprint(input: { userId: string; eventId: string }): string {
  return digest({
    operation: "tracking_event_reprocess",
    userId: input.userId.toLowerCase(),
    eventId: input.eventId.toLowerCase(),
  });
}

export function emailSettingFingerprint(input: { userId: string; body: EmailSettingInput }): string {
  return digest({
    operation: "tracking_email_settings_update",
    userId: input.userId.toLowerCase(),
    situation: input.body.situation,
    emailEnabled: input.body.emailEnabled,
  });
}

function digest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}
