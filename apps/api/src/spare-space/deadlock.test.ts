import { ConflictException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { withDeadlockRetries } from "./deadlock";

describe("deadlock retries", () => {
  it("retries a deadlock twice and then returns the successful result", async () => {
    let attempts = 0;
    const result = await withDeadlockRetries(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw Object.assign(new Error("deadlock"), { code: "40P01" });
      }
      return "reserved";
    });
    expect(result).toBe("reserved");
    expect(attempts).toBe(3);
  });

  it("returns DATABASE_DEADLOCK after three deadlocks and does not retry other errors", async () => {
    let deadlocks = 0;
    await expect(withDeadlockRetries(async () => {
      deadlocks += 1;
      throw Object.assign(new Error("deadlock"), { code: "40P01" });
    })).rejects.toBeInstanceOf(ConflictException);
    expect(deadlocks).toBe(3);
    let other = 0;
    await expect(withDeadlockRetries(async () => {
      other += 1;
      throw Object.assign(new Error("locked"), { code: "55P03" });
    })).rejects.toMatchObject({ code: "55P03" });
    expect(other).toBe(1);
  });
});
