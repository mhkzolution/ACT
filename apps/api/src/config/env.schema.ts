import { isIP } from "node:net";
import { z } from "zod";

export const TEST_JWT_SECRET = "test-only-jwt-secret-not-for-production-00";
export const TEST_ABUSE_HMAC_SECRET = "test-only-abuse-hmac-secret-not-for-production";

const EXAMPLE_JWT_SECRET = "replace-with-a-random-string-of-at-least-32-characters";
const EXAMPLE_ABUSE_HMAC_SECRET = "replace-with-a-random-abuse-hmac-secret-00";
const HMAC_SECRET_LENGTH = 32;

const RUNTIMES = ["development", "test", "production"] as const;

export type AppRuntime = (typeof RUNTIMES)[number];

const envSchema = z
  .object({
    DATABASE_URL: z.url(),
    API_PORT: z.coerce.number().int().min(1).max(65535),
    WEB_ORIGIN: z.url(),
    JWT_SECRET: z.string().min(32),
    NODE_ENV: z.string().optional(),
    NEXT_PUBLIC_API_URL: z.string().optional(),
    NEXT_PUBLIC_ACT_RUNTIME: z.string().optional(),
    TRUSTED_PROXY_HOPS: z.string().optional(),
    TRUSTED_PROXY_CIDRS: z.string().optional(),
    ABUSE_HMAC_ACTIVE_KEY_VERSION: z.string().optional(),
    ABUSE_HMAC_SECRET_V1: z.string().optional(),
    ABUSE_HMAC_SECRET_V2: z.string().optional(),
    REDIS_HOST: z.string().optional(),
    REDIS_PORT: z.string().optional(),
    REDIS_TLS: z.string().optional(),
    REDIS_USERNAME: z.string().optional(),
    REDIS_PASSWORD: z.string().optional(),
    REDIS_DB: z.string().optional(),
  })
  .superRefine((value, context) => {
    const runtime = resolveRuntime(value.NODE_ENV, value.NEXT_PUBLIC_ACT_RUNTIME, context);
    const publicApiUrl = parsePublicApiUrl(value.NEXT_PUBLIC_API_URL, context);
    parseTrustedProxyHops(value.TRUSTED_PROXY_HOPS, context);
    parseTrustedProxyCidrs(value.TRUSTED_PROXY_CIDRS, context);
    parseAbuseHmac(value, runtime, context);
    parseRedis(value, runtime, context);
    if (!runtime) {
      return;
    }
    const httpsOrigin = value.WEB_ORIGIN.startsWith("https://");
    const httpsApi = publicApiUrl?.startsWith("https://") ?? false;
    if (runtime !== "production" && (httpsOrigin || httpsApi)) {
      context.addIssue({
        code: "custom",
        path: ["NODE_ENV"],
        message: "NODE_ENV must be production when https is configured",
      });
    }
    if (runtime !== "production") {
      return;
    }
    if (!httpsOrigin) {
      context.addIssue({
        code: "custom",
        path: ["WEB_ORIGIN"],
        message: "WEB_ORIGIN must use https",
      });
    }
    if (publicApiUrl && !httpsApi) {
      context.addIssue({
        code: "custom",
        path: ["NEXT_PUBLIC_API_URL"],
        message: "NEXT_PUBLIC_API_URL must use https",
      });
    }
    if (value.JWT_SECRET === TEST_JWT_SECRET || value.JWT_SECRET === EXAMPLE_JWT_SECRET) {
      context.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message: "JWT_SECRET must be a production secret",
      });
    }
  });

export type HmacVersion = 1 | 2;

export type AbuseHmacKey = {
  version: HmacVersion;
  secret: string;
};

export type AbuseHmacConfig = {
  active: AbuseHmacKey;
  previous?: AbuseHmacKey;
};

export type RedisConfig = {
  host: string;
  port: number;
  tls: boolean;
  db: number;
  username?: string;
  password?: string;
};

export type ApiEnv = z.infer<typeof envSchema> & {
  runtime: AppRuntime;
  publicApiUrl?: string;
  trustedProxyHops?: number;
  trustedProxyCidrs: string[];
  abuseHmac: AbuseHmacConfig;
  redis?: RedisConfig;
};

export function parseEnv(source: NodeJS.ProcessEnv): ApiEnv {
  const parsed = envSchema.safeParse({
    DATABASE_URL: source.DATABASE_URL,
    API_PORT: source.API_PORT ?? "3001",
    WEB_ORIGIN: source.WEB_ORIGIN,
    JWT_SECRET: source.JWT_SECRET,
    NODE_ENV: source.NODE_ENV,
    NEXT_PUBLIC_API_URL: source.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_ACT_RUNTIME: source.NEXT_PUBLIC_ACT_RUNTIME,
    TRUSTED_PROXY_HOPS: source.TRUSTED_PROXY_HOPS,
    TRUSTED_PROXY_CIDRS: source.TRUSTED_PROXY_CIDRS,
    ABUSE_HMAC_ACTIVE_KEY_VERSION: source.ABUSE_HMAC_ACTIVE_KEY_VERSION,
    ABUSE_HMAC_SECRET_V1: source.ABUSE_HMAC_SECRET_V1,
    ABUSE_HMAC_SECRET_V2: source.ABUSE_HMAC_SECRET_V2,
    REDIS_HOST: source.REDIS_HOST,
    REDIS_PORT: source.REDIS_PORT,
    REDIS_TLS: source.REDIS_TLS,
    REDIS_USERNAME: source.REDIS_USERNAME,
    REDIS_PASSWORD: source.REDIS_PASSWORD,
    REDIS_DB: source.REDIS_DB,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.path.join(".")).join(", "));
  }
  const runtime = resolveRuntime(parsed.data.NODE_ENV, parsed.data.NEXT_PUBLIC_ACT_RUNTIME);
  const publicApiUrl = parsePublicApiUrl(parsed.data.NEXT_PUBLIC_API_URL);
  const trustedProxyHops = parseTrustedProxyHops(parsed.data.TRUSTED_PROXY_HOPS);
  const trustedProxyCidrs = parseTrustedProxyCidrs(parsed.data.TRUSTED_PROXY_CIDRS);
  const abuseHmac = parseAbuseHmac(parsed.data, runtime);
  const redis = parseRedis(parsed.data, runtime);
  if (!runtime || !trustedProxyCidrs || !abuseHmac) {
    throw new Error("NODE_ENV");
  }
  return {
    ...parsed.data,
    runtime,
    publicApiUrl,
    trustedProxyHops,
    trustedProxyCidrs,
    abuseHmac,
    redis,
  };
}

function resolveRuntime(
  nodeEnv: string | undefined,
  explicit: string | undefined,
  context?: z.RefinementCtx,
): AppRuntime | undefined {
  const node = classifyRuntime(nodeEnv, "NODE_ENV", context);
  const act = classifyRuntime(explicit, "NEXT_PUBLIC_ACT_RUNTIME", context);
  if (node === "invalid" || act === "invalid") {
    return undefined;
  }
  const selected = [node, act].filter((value) => value !== "unset");
  if (selected.includes("production") && selected.some((value) => value !== "production")) {
    context?.addIssue({
      code: "custom",
      path: ["NODE_ENV"],
      message: "NODE_ENV and NEXT_PUBLIC_ACT_RUNTIME disagree",
    });
    return undefined;
  }
  if (selected.includes("production")) {
    return "production";
  }
  if (selected.includes("test")) {
    return "test";
  }
  return "development";
}

function classifyRuntime(
  value: string | undefined,
  path: string,
  context?: z.RefinementCtx,
): AppRuntime | "unset" | "invalid" {
  if (value === undefined || value === "") {
    return "unset";
  }
  const known = RUNTIMES.find((runtime) => runtime === value);
  if (known) {
    return known;
  }
  context?.addIssue({
    code: "custom",
    path: [path],
    message: `${path} must be development, test, or production`,
  });
  return "invalid";
}

function parsePublicApiUrl(value: string | undefined, context?: z.RefinementCtx): string | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return value;
    }
  } catch {
    // The issue below reports the invalid value.
  }
  context?.addIssue({
    code: "custom",
    path: ["NEXT_PUBLIC_API_URL"],
    message: "NEXT_PUBLIC_API_URL must be an http(s) URL",
  });
  return undefined;
}

function parseTrustedProxyCidrs(
  value: string | undefined,
  context?: z.RefinementCtx,
): string[] | undefined {
  if (value === undefined || value.trim() === "") {
    return [];
  }
  const cidrs = value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (cidrs.every(isCidr)) {
    return cidrs;
  }
  context?.addIssue({
    code: "custom",
    path: ["TRUSTED_PROXY_CIDRS"],
    message: "TRUSTED_PROXY_CIDRS must be a comma-separated list of IPv4 or IPv6 CIDRs",
  });
  return undefined;
}

function isCidr(value: string): boolean {
  const slash = value.lastIndexOf("/");
  if (slash <= 0 || slash === value.length - 1) {
    return false;
  }
  const address = value.slice(0, slash);
  const prefix = value.slice(slash + 1);
  if (!/^\d+$/.test(prefix)) {
    return false;
  }
  const bits = Number(prefix);
  const family = isIP(address);
  if (family === 4) {
    return bits <= 32;
  }
  if (family === 6) {
    return bits <= 128;
  }
  return false;
}

type HmacSource = {
  JWT_SECRET: string;
  ABUSE_HMAC_ACTIVE_KEY_VERSION?: string;
  ABUSE_HMAC_SECRET_V1?: string;
  ABUSE_HMAC_SECRET_V2?: string;
};

function parseAbuseHmac(
  value: HmacSource,
  runtime: AppRuntime | undefined,
  context?: z.RefinementCtx,
): AbuseHmacConfig | undefined {
  const version = value.ABUSE_HMAC_ACTIVE_KEY_VERSION === "1"
    ? 1
    : value.ABUSE_HMAC_ACTIVE_KEY_VERSION === "2"
      ? 2
      : undefined;
  if (!version) {
    context?.addIssue({
      code: "custom",
      path: ["ABUSE_HMAC_ACTIVE_KEY_VERSION"],
      message: "ABUSE_HMAC_ACTIVE_KEY_VERSION must be 1 or 2",
    });
  }
  const secretV1 = readHmacSecret("ABUSE_HMAC_SECRET_V1", value.ABUSE_HMAC_SECRET_V1, value.JWT_SECRET, runtime, context);
  const secretV2 = readHmacSecret("ABUSE_HMAC_SECRET_V2", value.ABUSE_HMAC_SECRET_V2, value.JWT_SECRET, runtime, context);
  if (!version || secretV1 === "invalid" || secretV2 === "invalid") {
    return undefined;
  }
  const active = version === 1 ? secretV1 : secretV2;
  const previous = version === 1 ? secretV2 : secretV1;
  if (active === undefined) {
    context?.addIssue({
      code: "custom",
      path: [version === 1 ? "ABUSE_HMAC_SECRET_V1" : "ABUSE_HMAC_SECRET_V2"],
      message: "the active HMAC secret is required",
    });
    return undefined;
  }
  return {
    active: { version, secret: active },
    ...(previous ? { previous: { version: version === 1 ? 2 : 1, secret: previous } } : {}),
  };
}

function readHmacSecret(
  path: "ABUSE_HMAC_SECRET_V1" | "ABUSE_HMAC_SECRET_V2",
  value: string | undefined,
  jwtSecret: string,
  runtime: AppRuntime | undefined,
  context?: z.RefinementCtx,
): string | undefined | "invalid" {
  if (value === undefined || value === "") {
    return undefined;
  }
  const rejected = value.length < HMAC_SECRET_LENGTH
    || value === jwtSecret
    || (runtime === "production" && (value === TEST_ABUSE_HMAC_SECRET || value === EXAMPLE_ABUSE_HMAC_SECRET));
  if (!rejected) {
    return value;
  }
  context?.addIssue({
    code: "custom",
    path: [path],
    message: `${path} must be a dedicated secret of at least 32 characters`,
  });
  return "invalid";
}

type RedisSource = {
  REDIS_HOST?: string;
  REDIS_PORT?: string;
  REDIS_TLS?: string;
  REDIS_USERNAME?: string;
  REDIS_PASSWORD?: string;
  REDIS_DB?: string;
};

function parseRedis(
  value: RedisSource,
  runtime: AppRuntime | undefined,
  context?: z.RefinementCtx,
): RedisConfig | undefined {
  const host = value.REDIS_HOST?.trim();
  const portRaw = value.REDIS_PORT?.trim();
  const tlsRaw = value.REDIS_TLS?.trim();
  const username = value.REDIS_USERNAME?.trim();
  const password = value.REDIS_PASSWORD === "" ? undefined : value.REDIS_PASSWORD;
  const db = parseRedisDb(value.REDIS_DB, context);
  const configured = Boolean(host || portRaw || tlsRaw || username || password || value.REDIS_DB !== undefined);
  if (!configured) {
    return undefined;
  }
  let valid = true;
  if (!host) {
    valid = false;
    context?.addIssue({
      code: "custom",
      path: ["REDIS_HOST"],
      message: "REDIS_HOST is required when Redis is configured",
    });
  }
  const port = parseRedisPort(portRaw, context);
  if (port === undefined) {
    valid = false;
  }
  const tls = parseRedisTls(tlsRaw, runtime, context);
  if (tls === undefined) {
    valid = false;
  }
  if (db === undefined) {
    valid = false;
  }
  if (!valid || !host || port === undefined || tls === undefined || db === undefined) {
    return undefined;
  }
  return {
    host,
    port,
    tls,
    db,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
  };
}

function parseRedisDb(value: string | undefined, context?: z.RefinementCtx): number | undefined {
  if (value === undefined) {
    return 0;
  }
  const trimmed = value.trim();
  if (!/^(?:0|[1-9]|1[0-5])$/.test(trimmed)) {
    context?.addIssue({
      code: "custom",
      path: ["REDIS_DB"],
      message: "REDIS_DB must be an integer from 0 to 15",
    });
    return undefined;
  }
  return Number(trimmed);
}

function parseRedisPort(value: string | undefined, context?: z.RefinementCtx): number | undefined {
  if (value !== undefined && /^[1-9]\d*$/.test(value) && Number(value) <= 65535) {
    return Number(value);
  }
  context?.addIssue({
    code: "custom",
    path: ["REDIS_PORT"],
    message: "REDIS_PORT must be a port from 1 to 65535",
  });
  return undefined;
}

function parseRedisTls(
  value: string | undefined,
  runtime: AppRuntime | undefined,
  context?: z.RefinementCtx,
): boolean | undefined {
  if (runtime === "production") {
    if (value === "true") {
      return true;
    }
    context?.addIssue({
      code: "custom",
      path: ["REDIS_TLS"],
      message: "REDIS_TLS must be true in production",
    });
    return undefined;
  }
  if (value === undefined || value === "" || value === "false") {
    return false;
  }
  if (value === "true") {
    return true;
  }
  context?.addIssue({
    code: "custom",
    path: ["REDIS_TLS"],
    message: "REDIS_TLS must be true or false",
  });
  return undefined;
}

function parseTrustedProxyHops(value: string | undefined, context?: z.RefinementCtx): number | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  if (!/^[1-9]\d*$/.test(value) || Number(value) > 32) {
    context?.addIssue({
      code: "custom",
      path: ["TRUSTED_PROXY_HOPS"],
      message: "TRUSTED_PROXY_HOPS must be a positive integer",
    });
    return undefined;
  }
  return Number(value);
}
