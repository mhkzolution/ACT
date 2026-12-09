import { describe, expect, it } from "vitest";
import {
  formatDestinationCode,
  normalizeCountry,
  normalizePortCode,
  parseDestinationCode,
  portMatchesCountry,
} from "./destination.rules";

describe("destination codes", () => {
  it("formats the first code as DST-000001", () => {
    expect(formatDestinationCode(1)).toBe("DST-000001");
    expect(formatDestinationCode(42)).toBe("DST-000042");
  });

  it("accepts only DST- and six digits", () => {
    expect(parseDestinationCode("DST-000001")).toBe(1);
    expect(parseDestinationCode(" dst-000001 ")).toBeNull();
    expect(parseDestinationCode("ABC-000001")).toBeNull();
    expect(parseDestinationCode("DST-00001")).toBeNull();
    expect(parseDestinationCode("DST-000000")).toBeNull();
    expect(parseDestinationCode("DST-1000000")).toBeNull();
  });
});

describe("port codes", () => {
  it("treats a blank port code as omitted and uppercases a supplied one", () => {
    expect(normalizePortCode(null)).toBeNull();
    expect(normalizePortCode("  ")).toBeNull();
    expect(normalizePortCode(" usnyc ")).toBe("USNYC");
  });

  it("rejects a port code that is not five alphanumeric characters", () => {
    expect(normalizePortCode("USNY")).toBe("invalid");
    expect(normalizePortCode("US-NYC")).toBe("invalid");
  });

  it("requires the port prefix to match the country", () => {
    expect(normalizeCountry(" us ")).toBe("US");
    expect(normalizeCountry("USA")).toBeNull();
    expect(portMatchesCountry("USNYC", "US")).toBe(true);
    expect(portMatchesCountry("THBKK", "US")).toBe(false);
    expect(portMatchesCountry(null, "TH")).toBe(true);
  });
});
