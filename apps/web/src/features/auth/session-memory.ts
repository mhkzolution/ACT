"use client";

export type MemorySession = {
  accessToken: string;
  refreshToken: string;
};

let current: MemorySession | null = null;

function assertBrowser(): void {
  if (typeof window === "undefined") {
    throw new Error("Session memory is available only in the browser");
  }
}

export function saveSession(session: MemorySession): void {
  assertBrowser();
  current = {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
  };
}

export function readSession(): MemorySession | null {
  assertBrowser();
  if (!current) {
    return null;
  }
  return {
    accessToken: current.accessToken,
    refreshToken: current.refreshToken,
  };
}

export function clearSession(): void {
  assertBrowser();
  current = null;
}
