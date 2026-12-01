import { describe, expect, it } from "vitest";
import { progressiveDelayMs, retryAfterSeconds } from "./abuse-delay";

describe("progressiveDelayMs", () => {
  it("maps sequences 1 through 6 to the approved delays", () => {
    expect(progressiveDelayMs(1)).toBe(0);
    expect(progressiveDelayMs(2)).toBe(1000);
    expect(progressiveDelayMs(3)).toBe(2000);
    expect(progressiveDelayMs(4)).toBe(4000);
    expect(progressiveDelayMs(5)).toBe(8000);
    expect(progressiveDelayMs(6)).toBe(8000);
  });

  it("caps every later sequence at 8000 milliseconds", () => {
    expect(progressiveDelayMs(7)).toBe(8000);
    expect(progressiveDelayMs(100)).toBe(8000);
  });

  it("returns the maximum delay for zero, negative, fractional, and invalid input", () => {
    expect(progressiveDelayMs(0)).toBe(8000);
    expect(progressiveDelayMs(-1)).toBe(8000);
    expect(progressiveDelayMs(1.5)).toBe(8000);
    expect(progressiveDelayMs(Number.NaN)).toBe(8000);
    expect(progressiveDelayMs(Number.POSITIVE_INFINITY)).toBe(8000);
    expect(progressiveDelayMs("2")).toBe(8000);
  });
});

describe("retryAfterSeconds", () => {
  it("rounds positive durations up to whole seconds", () => {
    expect(retryAfterSeconds(0.2)).toBe(1);
    expect(retryAfterSeconds(3.4)).toBe(4);
    expect(retryAfterSeconds(15)).toBe(15);
    expect(retryAfterSeconds(42.6)).toBe(43);
  });

  it("returns zero when no time remains", () => {
    expect(retryAfterSeconds(0)).toBe(0);
  });

  it("rejects negative and invalid durations", () => {
    expect(() => retryAfterSeconds(-0.1)).toThrow(/retry-after/);
    expect(() => retryAfterSeconds(Number.NaN)).toThrow(/retry-after/);
    expect(() => retryAfterSeconds(Number.POSITIVE_INFINITY)).toThrow(/retry-after/);
    expect(() => retryAfterSeconds("4")).toThrow(/retry-after/);
  });
});
