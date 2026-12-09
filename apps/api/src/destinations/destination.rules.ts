export const DESTINATION_CODE_PREFIX = "DST-";
export const DESTINATION_CODE_MAX = 999999;
export const DESTINATION_CODE_WARNING_BELOW = 1000;

export function formatDestinationCode(numeric: number): string {
  return `${DESTINATION_CODE_PREFIX}${String(numeric).padStart(6, "0")}`;
}

export function parseDestinationCode(value: string): number | null {
  const match = /^DST-(\d{6})$/.exec(value.trim());
  if (!match?.[1]) {
    return null;
  }
  const numeric = Number(match[1]);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > DESTINATION_CODE_MAX) {
    return null;
  }
  return numeric;
}

export function normalizeCountry(value: string): string | null {
  const country = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    return null;
  }
  return country;
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const text = value.trim();
  return text.length === 0 ? null : text;
}

export function normalizePortCode(value: string | null | undefined): string | null | "invalid" {
  const text = normalizeOptionalText(value);
  if (text === null) {
    return null;
  }
  const portCode = text.toUpperCase();
  if (!/^[A-Z0-9]{5}$/.test(portCode)) {
    return "invalid";
  }
  return portCode;
}

export function portMatchesCountry(portCode: string | null, country: string): boolean {
  if (portCode === null) {
    return true;
  }
  return portCode.slice(0, 2) === country;
}
