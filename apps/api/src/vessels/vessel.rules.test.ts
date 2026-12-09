import { describe, expect, it } from "vitest";
import { normalizeVesselCode, normalizeVesselName } from "./vessel.rules";

describe("vessel codes", () => {
  it("trims and uppercases a manual code", () => {
    expect(normalizeVesselCode(" ab-001 ")).toBe("AB-001");
  });

  it("rejects a blank, oversized, or malformed code", () => {
    expect(normalizeVesselCode("   ")).toBeNull();
    expect(normalizeVesselCode("-AB")).toBeNull();
    expect(normalizeVesselCode("AB-")).toBeNull();
    expect(normalizeVesselCode("AB--1")).toBeNull();
    expect(normalizeVesselCode("A".repeat(33))).toBeNull();
  });
});

describe("vessel names", () => {
  it("trims the name and keeps the entered case", () => {
    expect(normalizeVesselName("  Pacific Star  ")).toBe("Pacific Star");
  });

  it("rejects a blank name", () => {
    expect(normalizeVesselName("   ")).toBeNull();
    expect(normalizeVesselName(null)).toBeNull();
  });
});
