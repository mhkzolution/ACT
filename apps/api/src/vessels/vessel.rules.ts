const CODE_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

export function normalizeVesselCode(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const code = value.trim().toUpperCase();
  if (code.length < 1 || code.length > 32 || !CODE_PATTERN.test(code)) {
    return null;
  }
  return code;
}

export function normalizeVesselName(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const name = value.trim();
  if (name.length < 1 || name.length > 200) {
    return null;
  }
  return name;
}
