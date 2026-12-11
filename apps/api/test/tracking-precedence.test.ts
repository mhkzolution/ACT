import { describe, expect, it } from "vitest";
import { approvalPrecedence } from "../src/tracking/tracking-approval";

const stamp = new Date("2026-12-11T06:00:00.000Z");

describe("approval precedence", () => {
  it("does not replace current tracking when the timestamps are equal", () => {
    const equalCorrection = approvalPrecedence({
      historical: false,
      stamp,
      manualCorrectedAt: stamp,
      storedApprovalAt: null,
    });
    expect(equalCorrection).toEqual({ allowed: false, blockedByCorrection: true });

    const equalDecision = approvalPrecedence({
      historical: false,
      stamp,
      manualCorrectedAt: null,
      storedApprovalAt: stamp,
    });
    expect(equalDecision).toEqual({ allowed: false, blockedByCorrection: false });
  });

  it("allows a strictly newer approval and keeps a historical decision off current state", () => {
    const newer = approvalPrecedence({
      historical: false,
      stamp,
      manualCorrectedAt: new Date(stamp.getTime() - 1),
      storedApprovalAt: new Date(stamp.getTime() - 1),
    });
    expect(newer.allowed).toBe(true);

    const historical = approvalPrecedence({
      historical: true,
      stamp,
      manualCorrectedAt: null,
      storedApprovalAt: null,
    });
    expect(historical.allowed).toBe(false);
  });
});
