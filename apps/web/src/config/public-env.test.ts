import { describe, expect, it } from "vitest";
import { parsePublicEnv, publicApiBaseUrl } from "./public-env";

describe("public API environment", () => {
  it("accepts a configured http URL for local development", () => {
    expect(parsePublicEnv({ NEXT_PUBLIC_API_URL: "http://localhost:3001" })).toEqual({
      runtime: "development",
      apiUrl: "http://localhost:3001",
    });
    expect(publicApiBaseUrl({})).toBe("http://localhost:3001");
  });

  it("rejects a malformed public API URL", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_API_URL: "not a url" })).toThrow(/NEXT_PUBLIC_API_URL/);
    expect(() => parsePublicEnv({ NEXT_PUBLIC_API_URL: "ftp://files.example" })).toThrow(
      /NEXT_PUBLIC_API_URL/,
    );
  });

  it("rejects a misspelled runtime and https without an explicit production runtime", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_ACT_RUNTIME: "prod" })).toThrow(/NEXT_PUBLIC_ACT_RUNTIME/);
    expect(() => parsePublicEnv({ NEXT_PUBLIC_API_URL: "https://api.example" })).toThrow(
      /NEXT_PUBLIC_ACT_RUNTIME/,
    );
  });

  it("requires https in production and does not invent a hostname", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_ACT_RUNTIME: "production",
        NEXT_PUBLIC_API_URL: "http://api.example",
      }),
    ).toThrow(/NEXT_PUBLIC_API_URL/);
    expect(
      parsePublicEnv({
        NEXT_PUBLIC_ACT_RUNTIME: "production",
        NEXT_PUBLIC_API_URL: "https://api.example",
      }).apiUrl,
    ).toBe("https://api.example");
    expect(() => parsePublicEnv({ NEXT_PUBLIC_ACT_RUNTIME: "production" })).toThrow(
      /NEXT_PUBLIC_API_URL/,
    );
    expect(() => publicApiBaseUrl({ NEXT_PUBLIC_ACT_RUNTIME: "production" })).toThrow(
      /NEXT_PUBLIC_API_URL/,
    );
  });
});
