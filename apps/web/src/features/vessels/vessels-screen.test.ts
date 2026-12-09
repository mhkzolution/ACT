import { describe, expect, it } from "vitest";
import { vesselFieldMessage } from "./vessels-screen";

describe("vessel field messages", () => {
  it("explains duplicate codes, inactive carriers, and a locked carrier", () => {
    expect(vesselFieldMessage("Vessel code already exists")).toMatch(/inactive vessel/);
    expect(vesselFieldMessage("Carrier is inactive")).toMatch(/inactive carrier/);
    expect(vesselFieldMessage("Carrier cannot be changed")).toMatch(/cannot be changed/);
  });
});
