const MAX_DELAY_MS = 8000;

export function progressiveDelayMs(sequence: unknown): number {
  switch (sequence) {
    case 1:
      return 0;
    case 2:
      return 1000;
    case 3:
      return 2000;
    case 4:
      return 4000;
    default:
      return MAX_DELAY_MS;
  }
}

export function retryAfterSeconds(remainingSeconds: unknown): number {
  if (
    typeof remainingSeconds !== "number" ||
    !Number.isFinite(remainingSeconds) ||
    remainingSeconds < 0
  ) {
    throw new Error("invalid retry-after");
  }
  if (remainingSeconds === 0) {
    return 0;
  }
  return Math.ceil(remainingSeconds);
}
