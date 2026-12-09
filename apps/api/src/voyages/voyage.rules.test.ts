import { describe, expect, it } from "vitest";
import { etdClearRejection, normalizeVoyageNumber, parseEtd } from "./voyage.rules";

describe("voyage numbers", () => {
  it("trims and uppercases a shipping-line number", () => {
    expect(normalizeVoyageNumber(" 012w ")).toBe("012W");
    expect(normalizeVoyageNumber("A")).toBe("A");
    expect(normalizeVoyageNumber("A".repeat(16))).toBe("A".repeat(16));
  });

  it("rejects an empty, long, or punctuated number", () => {
    expect(normalizeVoyageNumber("   ")).toBeNull();
    expect(normalizeVoyageNumber("A".repeat(17))).toBeNull();
    expect(normalizeVoyageNumber("01 2W")).toBeNull();
    expect(normalizeVoyageNumber("AB-1")).toBeNull();
    expect(normalizeVoyageNumber("012W.")).toBeNull();
  });
});

describe("etd clearing", () => {
  it("allows a clear when no space allocation is reported", () => {
    expect(etdClearRejection(false)).toBeNull();
  });

  it("keeps an ETD change from affecting a space allocation", () => {
    expect(etdClearRejection(true)).toBeNull();
  });

  it("parses an ISO timestamp and rejects a blank string", () => {
    expect(parseEtd("2026-12-03T02:30:00.000Z")).toEqual(new Date("2026-12-03T02:30:00.000Z"));
    expect(parseEtd(null)).toBeNull();
    expect(parseEtd(" ")).toBe("invalid");
    expect(parseEtd("not-a-time")).toBe("invalid");
  });
});
