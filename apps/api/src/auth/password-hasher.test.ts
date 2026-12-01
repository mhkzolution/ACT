import { hash, verify } from "@node-rs/argon2";
import { describe, expect, it } from "vitest";
import { ARGON2_MEMORY_KIB, hashPassword, verifyPassword } from "./password-hasher";

describe("password hasher", () => {
  it("verifies the correct password and rejects the wrong one", async () => {
    const password = "correct-horse-battery";
    const passwordHash = await hashPassword(password);
    expect(passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(passwordHash).toContain("m=19456,t=2,p=1");
    expect(passwordHash.includes(password)).toBe(false);
    expect(await verifyPassword(passwordHash, password)).toBe(true);
    expect(await verifyPassword(passwordHash, "wrong-password")).toBe(false);
  });

  it("rejects a weaker Argon2id hash even when the password matches", async () => {
    const password = "correct-horse-battery";
    const weak = await hash(password, {
      algorithm: 2,
      memoryCost: 32,
      timeCost: 1,
      parallelism: 1,
    });
    expect(weak).not.toContain(`m=${ARGON2_MEMORY_KIB},t=2,p=1`);
    expect(await verify(weak, password)).toBe(true);
    expect(await verifyPassword(weak, password)).toBe(false);
  });

  it("rejects Argon2i and a different iteration count", async () => {
    const password = "correct-horse-battery";
    const argon2i = await hash(password, {
      algorithm: 1,
      memoryCost: ARGON2_MEMORY_KIB,
      timeCost: 2,
      parallelism: 1,
    });
    const extraPass = await hash(password, {
      algorithm: 2,
      memoryCost: ARGON2_MEMORY_KIB,
      timeCost: 3,
      parallelism: 1,
    });
    expect(await verify(argon2i, password)).toBe(true);
    expect(await verify(extraPass, password)).toBe(true);
    expect(await verifyPassword(argon2i, password)).toBe(false);
    expect(await verifyPassword(extraPass, password)).toBe(false);
  });

  it("rejects malformed PHC strings", async () => {
    const password = "correct-horse-battery";
    expect(await verifyPassword("", password)).toBe(false);
    expect(await verifyPassword("not-a-phc-string", password)).toBe(false);
    expect(await verifyPassword("$argon2id$", password)).toBe(false);
    expect(await verifyPassword("$argon2id$v=19$m=19456,t=2,p=1$", password)).toBe(false);
  });
});
