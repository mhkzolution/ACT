import { describe, expect, it } from "vitest";
import {
  CONTAINER_TYPES,
  agreedByType,
  agreedChangeAllowed,
  availableQuantity,
  parseMonth,
} from "./monthly-pool.rules";

describe("monthly pool quantity rules", () => {
  it("accepts only the three container types", () => {
    expect(CONTAINER_TYPES).toEqual(["20GP", "40DC", "40HC"]);
  });

  it("stores a month as the first calendar day without accepting a day in the request", () => {
    expect(parseMonth("2026-12")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(parseMonth("2026-13")).toBeNull();
    expect(parseMonth("2026-12-01")).toBeNull();
  });

  it("treats a missing container type as agreed quantity zero", () => {
    expect(agreedByType([{ containerType: "20GP", agreedQuantity: 40 }])).toEqual({
      "20GP": 40,
      "40DC": 0,
      "40HC": 0,
    });
  });

  it("calculates available as agreed minus reserved minus confirmed", () => {
    expect(availableQuantity(40, 10, 15)).toBe(15);
    expect(availableQuantity(0, 0, 0)).toBe(0);
  });

  it("rejects an agreed quantity below the active allocation", () => {
    expect(agreedChangeAllowed(9, 10)).toBe(false);
    expect(agreedChangeAllowed(10, 10)).toBe(true);
    expect(agreedChangeAllowed(-1, 0)).toBe(false);
  });
});
