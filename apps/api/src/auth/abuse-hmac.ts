import { createHmac } from "node:crypto";
import type { AbuseHmacConfig, AbuseHmacKey, HmacVersion } from "../config/env.schema";

export type AbuseHmacDigest = {
  version: HmacVersion;
  digest: string;
};

export type AbuseHmacMaterial = {
  active: AbuseHmacDigest;
  previous?: AbuseHmacDigest;
};

export function abuseEmailHmac(email: string, keys: AbuseHmacConfig): AbuseHmacMaterial {
  const normalized = email.trim().toLowerCase();
  const active = digestFor(normalized, keys.active);
  if (!keys.previous) {
    return { active };
  }
  return { active, previous: digestFor(normalized, keys.previous) };
}

function digestFor(normalizedEmail: string, key: AbuseHmacKey): AbuseHmacDigest {
  return {
    version: key.version,
    digest: createHmac("sha256", key.secret).update(normalizedEmail).digest("hex"),
  };
}
