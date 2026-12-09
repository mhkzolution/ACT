export const PARTY_CODE_MAX = 999999;
export const PARTY_CODE_WARNING_BELOW = 1000;

export type PartyKind = "customer" | "shipper" | "consignee";

export const PARTY_PREFIX: Record<PartyKind, string> = {
  customer: "CUS-",
  shipper: "SHP-",
  consignee: "CNE-",
};

export function formatPartyCode(kind: PartyKind, numeric: number): string {
  return `${PARTY_PREFIX[kind]}${String(numeric).padStart(6, "0")}`;
}

export function parsePartyCode(kind: PartyKind, value: string): number | null {
  const prefix = PARTY_PREFIX[kind].replace("-", "\\-");
  const match = new RegExp(`^${prefix}(\\d{6})$`).exec(value.trim());
  if (!match?.[1]) {
    return null;
  }
  const numeric = Number(match[1]);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > PARTY_CODE_MAX) {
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

export function normalizeTaxId(
  value: string | null | undefined,
): { taxId: string | null } | { error: "alphanumeric" } {
  const text = normalizeOptionalText(value);
  if (text === null) {
    return { taxId: null };
  }
  const stripped = text.replace(/[\s./-]+/g, "");
  if (stripped.length === 0) {
    return { taxId: null };
  }
  if (!/^[0-9]+$/.test(stripped)) {
    return { error: "alphanumeric" };
  }
  return { taxId: stripped };
}

export function companyNamesMatch(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

export function contactEmailKey(value: string | null | undefined): string | null {
  const text = normalizeOptionalText(value);
  return text === null ? null : text.toLocaleLowerCase();
}
