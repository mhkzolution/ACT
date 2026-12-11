import { describe, expect, it } from "vitest";
import { deriveBookingEta } from "./booking-eta";

const earlier = new Date("2026-12-01T00:00:00.000Z");
const later = new Date("2026-12-11T08:30:00.000Z");

describe("deriveBookingEta", () => {
  it("uses the maximum ETA when every container has one", () => {
    expect(deriveBookingEta([earlier, later])).toEqual({
      eta: later.toISOString(),
      completeness: null,
    });
  });

  it("returns the maximum present ETA and Incomplete when some ETAs are missing", () => {
    expect(deriveBookingEta([null, earlier, later])).toEqual({
      eta: later.toISOString(),
      completeness: "Incomplete",
    });
  });

  it("returns Unknown when no container has an ETA", () => {
    expect(deriveBookingEta([])).toEqual({ eta: null, completeness: "Unknown" });
    expect(deriveBookingEta([null, null])).toEqual({ eta: null, completeness: "Unknown" });
  });
});
