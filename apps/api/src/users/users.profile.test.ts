import { describe, expect, it } from "vitest";
import { createUserBody, updateUserBody } from "./users.controller";

const password = "profile-password-value";

describe("user profile validation", () => {
  it("requires first name, last name, and nickname on create and trims them", () => {
    const base = { email: "ada@act.local", password, role: "CS" as const };
    expect(createUserBody.safeParse(base).success).toBe(false);
    expect(createUserBody.safeParse({ ...base, lastName: "Lovelace", nickname: "Addy" }).success).toBe(false);
    expect(createUserBody.safeParse({ ...base, firstName: "Ada", nickname: "Addy" }).success).toBe(false);
    expect(createUserBody.safeParse({ ...base, firstName: "Ada", lastName: "Lovelace" }).success).toBe(false);
    expect(createUserBody.safeParse({ ...base, firstName: "   ", lastName: "Lovelace", nickname: "Addy" }).success).toBe(false);
    expect(createUserBody.safeParse({ ...base, firstName: "Ada", lastName: " ", nickname: "Addy" }).success).toBe(false);
    expect(createUserBody.safeParse({ ...base, firstName: "Ada", lastName: "Lovelace", nickname: "\t" }).success).toBe(false);
    expect(createUserBody.parse({
      ...base,
      firstName: "  Ada  ",
      lastName: "  Lovelace  ",
      nickname: "  Addy  ",
    })).toMatchObject({ firstName: "Ada", lastName: "Lovelace", nickname: "Addy" });
  });

  it("validates profile fields only when an update supplies them", () => {
    expect(updateUserBody.safeParse({ email: "ada@act.local", version: 1 }).success).toBe(true);
    expect(updateUserBody.safeParse({ email: "ada@act.local", version: 1, firstName: " " }).success).toBe(false);
    expect(updateUserBody.safeParse({ email: "ada@act.local", version: 1, lastName: "" }).success).toBe(false);
    expect(updateUserBody.safeParse({ email: "ada@act.local", version: 1, nickname: "   " }).success).toBe(false);
    expect(updateUserBody.parse({
      email: "ada@act.local",
      version: 2,
      firstName: "  Grace  ",
      lastName: "  Hopper  ",
      nickname: "  Amazing  ",
    })).toMatchObject({ firstName: "Grace", lastName: "Hopper", nickname: "Amazing", version: 2 });
  });
});
