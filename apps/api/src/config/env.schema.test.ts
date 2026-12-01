import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.schema";

describe("parseEnv", () => {
  it("applies the default API port", () => {
    const parsed = parseEnv({
      DATABASE_URL: "postgresql://act:act@localhost:5432/act?schema=public",
      WEB_ORIGIN: "http://localhost:3000",
    });
    expect(parsed.API_PORT).toBe(3001);
  });

  it("rejects a missing database url", () => {
    expect(() =>
      parseEnv({
        WEB_ORIGIN: "http://localhost:3000",
      }),
    ).toThrow(/DATABASE_URL/);
  });
});
