import { describe, expect, it } from "vitest";
import { formatBangkokDateTime } from "./format-bangkok-date-time";

describe("formatBangkokDateTime", () => {
  it("formats a UTC instant in Asia/Bangkok", () => {
    expect(formatBangkokDateTime("2026-12-01T02:30:00.000Z")).toBe(
      "2026-12-01 09:30",
    );
  });

  it("throws RangeError for an unparseable instant", () => {
    expect(() => formatBangkokDateTime("not-a-date")).toThrow(RangeError);
  });
});