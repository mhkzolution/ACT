import { afterEach, describe, expect, it, vi } from "vitest";
import { getHealth } from "./index";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getHealth", () => {
  it("returns a 200 health body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            status: "ok",
            database: "up",
            timestamp: "2026-12-01T02:30:00.000Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(getHealth({ baseUrl: "http://localhost:3001" })).resolves.toEqual({
      status: "ok",
      database: "up",
      timestamp: "2026-12-01T02:30:00.000Z",
    });
  });

  it("returns a 503 health body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            status: "error",
            database: "down",
            timestamp: "2026-12-01T02:30:00.000Z",
          }),
          { status: 503, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(getHealth({ baseUrl: "http://localhost:3001" })).resolves.toMatchObject({
      status: "error",
      database: "down",
    });
  });

  it("rejects a non-health error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("nope", { status: 500 })),
    );

    await expect(getHealth({ baseUrl: "http://localhost:3001" })).rejects.toThrow(
      /health/i,
    );
  });
});
