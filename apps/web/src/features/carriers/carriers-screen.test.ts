import { describe, expect, it } from "vitest";
import { carrierFieldMessage } from "./carriers-screen";

describe("carrier field messages", () => {
  it("explains duplicate codes, SCAC syntax, and email errors", () => {
    expect(carrierFieldMessage("Carrier code already exists")).toMatch(/inactive carrier/);
    expect(carrierFieldMessage("SCAC must be four letters or digits")).toMatch(/official registration/);
    expect(carrierFieldMessage("Email format is invalid")).toBe("Enter a valid email address.");
    expect(carrierFieldMessage("Something else")).toBeNull();
  });
});
