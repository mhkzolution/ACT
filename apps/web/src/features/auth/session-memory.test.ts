import { afterEach, describe, expect, it, vi } from "vitest";
import source from "./session-memory.ts?raw";

describe("memory session", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("keeps tokens in module memory and ignores browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { saveSession, readSession } = await import("./session-memory");
    saveSession({ accessToken: "access", refreshToken: "refresh" });
    expect(readSession()).toEqual({ accessToken: "access", refreshToken: "refresh" });
    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
  });

  it("is a client module and refuses server-side token access", async () => {
    expect(source.startsWith('"use client"')).toBe(true);
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    const memory = await import("./session-memory");
    expect(() => memory.saveSession({ accessToken: "access", refreshToken: "refresh" })).toThrow(
      /browser/,
    );
    expect(() => memory.readSession()).toThrow(/browser/);
    expect(() => memory.clearSession()).toThrow(/browser/);
    vi.unstubAllGlobals();
    expect(memory.readSession()).toBeNull();
  });

  it("notifies subscribers when the session is saved or cleared", async () => {
    const { saveSession, clearSession, subscribeSession, readSession } = await import("./session-memory");
    const seen: Array<string | null> = [];
    const unsubscribe = subscribeSession(() => {
      seen.push(readSession()?.accessToken ?? null);
    });
    saveSession({ accessToken: "access", refreshToken: "refresh" });
    clearSession();
    unsubscribe();
    saveSession({ accessToken: "later", refreshToken: "refresh" });
    expect(seen).toEqual(["access", null]);
    clearSession();
  });

  it("requires login again after a reload", async () => {
    vi.resetModules();
    const first = await import("./session-memory");
    first.saveSession({ accessToken: "access", refreshToken: "refresh" });
    vi.resetModules();
    const reloaded = await import("./session-memory");
    expect(reloaded.readSession()).toBeNull();
  });
});
