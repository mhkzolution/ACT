import { describe, expect, it } from "vitest";
import {
  loginFailureMessage,
  loginFieldErrors,
  loginFormErrorKind,
  persistRememberedEmail,
  readRememberedEmail,
  REMEMBERED_EMAIL_KEY,
} from "./login";

describe("login field errors", () => {
  it("requires email and password", () => {
    expect(loginFieldErrors("  ", "")).toEqual({
      email: "Email is required.",
      password: "Password is required.",
    });
  });

  it("accepts a trimmed email and a password", () => {
    expect(loginFieldErrors("  person@act.local  ", "secret")).toEqual({});
  });

  it("rejects an email that is not a company address", () => {
    expect(loginFieldErrors("not-an-email", "secret")).toEqual({
      email: "Enter a valid email address.",
    });
  });

  it("rejects values longer than the API accepts", () => {
    expect(loginFieldErrors("a".repeat(321), "p")).toEqual({
      email: "Email must be 320 characters or fewer.",
    });
    expect(loginFieldErrors("person@act.local", "p".repeat(1025))).toEqual({
      password: "Password must be 1024 characters or fewer.",
    });
  });
});

describe("login failure messages", () => {
  it("uses one credential message and does not echo the server body", () => {
    expect(loginFailureMessage(401, { message: "Invalid email or password" }, null)).toBe(
      "Invalid email or password. Please try again.",
    );
    expect(loginFailureMessage(401, { message: "No account for this email" }, null)).toBe(
      "Invalid email or password. Please try again.",
    );
    expect(loginFormErrorKind("Invalid email or password. Please try again.")).toBe("credentials");
  });

  it("includes the Retry-After value for too many requests", () => {
    expect(loginFailureMessage(429, { message: "Too many requests" }, "12")).toBe(
      "Too many requests. Try again in 12 seconds.",
    );
  });

  it("reports unavailable and unreachable sign-in separately", () => {
    expect(loginFailureMessage(503, { message: "Service unavailable" }, null)).toBe(
      "Service unavailable",
    );
    expect(loginFailureMessage(0, null, null)).toBe(
      "Unable to connect to ACT server. Please try again.",
    );
    expect(loginFormErrorKind("Unable to connect to ACT server. Please try again.")).toBe("connection");
  });
});

describe("remembered email", () => {
  it("stores only the email address", () => {
    const stored = new Map<string, string>();
    const storage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        stored.set(key, value);
      },
      removeItem: (key: string) => {
        stored.delete(key);
      },
    };
    persistRememberedEmail(storage, "  person@act.local  ", true);
    expect(stored.size).toBe(1);
    expect(stored.get(REMEMBERED_EMAIL_KEY)).toBe("person@act.local");
    expect(readRememberedEmail(storage)).toBe("person@act.local");
    persistRememberedEmail(storage, "person@act.local", false);
    expect(stored.size).toBe(0);
    expect(readRememberedEmail(storage)).toBe("");
  });
});
