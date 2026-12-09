import { describe, expect, it } from "vitest";
import { destinationFieldMessage } from "./destinations-screen";

describe("destination field messages", () => {
  it("explains a port code that does not match the country", () => {
    expect(destinationFieldMessage("Port code does not match country")).toMatch(/Remove or correct Port Code/);
  });

  it("explains an invalid port code", () => {
    expect(destinationFieldMessage("Port code must be five letters or digits")).toMatch(/five letters or digits/);
  });
});
