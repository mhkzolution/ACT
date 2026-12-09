const CODE_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const SCAC_PATTERN = /^[A-Z0-9]{4}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[0-9+(). -]+$/;

export function normalizeCarrierCode(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const code = value.trim().toUpperCase();
  if (code.length < 1 || code.length > 32 || !CODE_PATTERN.test(code)) {
    return null;
  }
  return code;
}

export function normalizeCarrierName(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const name = value.trim();
  if (name.length < 1 || name.length > 200) {
    return null;
  }
  return name;
}

export function normalizeScac(value: string | null | undefined): string | null | "invalid" {
  if (value === undefined || value === null) {
    return null;
  }
  const scac = value.trim().toUpperCase();
  if (scac.length === 0) {
    return null;
  }
  if (!SCAC_PATTERN.test(scac)) {
    return "invalid";
  }
  return scac;
}

export function normalizeEmail(value: string | null | undefined): string | null | "invalid" {
  if (value === undefined || value === null) {
    return null;
  }
  const email = value.trim();
  if (email.length === 0) {
    return null;
  }
  if (email.length > 200 || !EMAIL_PATTERN.test(email)) {
    return "invalid";
  }
  return email;
}

export function normalizePhone(value: string | null | undefined): string | null | "invalid" {
  if (value === undefined || value === null) {
    return null;
  }
  const phone = value.trim();
  if (phone.length === 0) {
    return null;
  }
  if (phone.length > 40 || !PHONE_PATTERN.test(phone)) {
    return "invalid";
  }
  return phone;
}

export function normalizeOptionalCarrierText(
  value: string | null | undefined,
  maxLength: number,
): string | null | "invalid" {
  if (value === undefined || value === null) {
    return null;
  }
  const text = value.trim();
  if (text.length === 0) {
    return null;
  }
  if (text.length > maxLength) {
    return "invalid";
  }
  return text;
}
