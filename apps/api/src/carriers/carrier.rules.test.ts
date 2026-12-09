import { describe, expect, it } from "vitest";
import {
  normalizeCarrierCode,
  normalizeEmail,
  normalizePhone,
  normalizeScac,
} from "./carrier.rules";

describe("carrier codes", () => {
  it("trims and uppercases a manual code", () => {
    expect(normalizeCarrierCode(" ab-001 ")).toBe("AB-001");
  });

  it("rejects a blank, oversized, or malformed code", () => {
    expect(normalizeCarrierCode("   ")).toBeNull();
    expect(normalizeCarrierCode("-AB")).toBeNull();
    expect(normalizeCarrierCode("AB-")).toBeNull();
    expect(normalizeCarrierCode("AB--1")).toBeNull();
    expect(normalizeCarrierCode("A".repeat(33))).toBeNull();
  });
});

describe("scac and contact fields", () => {
  it("uppercases a four-character SCAC and treats blank as empty", () => {
    expect(normalizeScac(" ab12 ")).toBe("AB12");
    expect(normalizeScac("  ")).toBeNull();
    expect(normalizeScac(null)).toBeNull();
  });

  it("rejects a SCAC that is not four letters or digits", () => {
    expect(normalizeScac("ABC")).toBe("invalid");
    expect(normalizeScac("ABCDE")).toBe("invalid");
    expect(normalizeScac("AB-1")).toBe("invalid");
  });

  it("trims email and rejects a value that is not an email", () => {
    expect(normalizeEmail("  ops@act.local  ")).toBe("ops@act.local");
    expect(normalizeEmail("  ")).toBeNull();
    expect(normalizeEmail("not-an-email")).toBe("invalid");
  });

  it("trims a phone number and rejects letters", () => {
    expect(normalizePhone(" +66 2-123 ")).toBe("+66 2-123");
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("call me")).toBe("invalid");
  });
});
