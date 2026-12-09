import { describe, expect, it } from "vitest";
import { etdUpdateField, voyageFieldMessage } from "./voyages-screen";

describe("voyage field messages", () => {
  it("explains the number, a fixed vessel, and a blocked ETD clear", () => {
    expect(voyageFieldMessage("Voyage number already exists")).toMatch(/inactive voyage/);
    expect(voyageFieldMessage("Vessel cannot be changed")).toMatch(/cannot be changed/);
    expect(voyageFieldMessage("ETD cannot be cleared while a space allocation exists")).toMatch(/space allocation/);
  });

  it("preserves an unchanged ETD, including seconds, and sends a change or a clear", () => {
    const precise = "2026-12-01T02:30:45.123Z";
    expect(etdUpdateField(precise, "2026-12-01T09:30", false)).toEqual({});
    expect(etdUpdateField(precise, "", false)).toEqual({});
    expect(etdUpdateField(null, "", false)).toEqual({});
    expect(etdUpdateField(precise, "2026-12-02T10:15", false)).toEqual({ etd: "2026-12-02T03:15:00.000Z" });
    expect(etdUpdateField(precise, "2026-12-01T09:30", true)).toEqual({ etd: null });
  });
});
