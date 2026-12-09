import { describe, expect, it } from "vitest";
import { linkEligible, quantitiesMatch } from "./actual-booking.rules";

describe("actual booking matching", () => {
  it("accepts the same container type and quantity", () => {
    expect(quantitiesMatch({ containerType: "40HC", quantity: 2 }, { containerType: "40HC", quantity: 2 })).toBe(true);
  });

  it("rejects a different quantity or container type", () => {
    expect(quantitiesMatch({ containerType: "40HC", quantity: 2 }, { containerType: "40HC", quantity: 1 })).toBe(false);
    expect(quantitiesMatch({ containerType: "40HC", quantity: 2 }, { containerType: "40DC", quantity: 2 })).toBe(false);
  });

  it("links only a confirmed allocation that is not already linked", () => {
    expect(linkEligible("confirmed", null)).toBe(true);
    expect(linkEligible("reserved", null)).toBe(false);
    expect(linkEligible("released", null)).toBe(false);
    expect(linkEligible("confirmed", "20000000-0000-4000-8000-000000000001")).toBe(false);
  });
});
