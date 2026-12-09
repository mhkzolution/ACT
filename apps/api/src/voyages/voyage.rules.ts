const NUMBER_PATTERN = /^[A-Z0-9]{1,16}$/;

export function normalizeVoyageNumber(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const voyageNumber = value.trim().toUpperCase();
  if (!NUMBER_PATTERN.test(voyageNumber)) {
    return null;
  }
  return voyageNumber;
}

export function parseEtd(value: string | null | undefined): Date | null | "invalid" {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    return "invalid";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "invalid";
  }
  return parsed;
}

export const ETD_CLEAR_BLOCKED = "ETD cannot be cleared while a space allocation exists";

export function etdClearRejection(hasSpaceAllocation: boolean): string | null {
  void hasSpaceAllocation;
  return null;
}
