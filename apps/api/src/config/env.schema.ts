import { z } from "zod";

export const TEST_JWT_SECRET = "test-only-jwt-secret-not-for-production-00";

const EXAMPLE_JWT_SECRET = "replace-with-a-random-string-of-at-least-32-characters";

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
  })
  .superRefine((value, context) => {
    const runtime = resolveRuntime(value.NODE_ENV, value.NEXT_PUBLIC_ACT_RUNTIME, context);
    const publicApiUrl = parsePublicApiUrl(value.NEXT_PUBLIC_API_URL, context);
    parseTrustedProxyHops(value.TRUSTED_PROXY_HOPS, context);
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

export type ApiEnv = z.infer<typeof envSchema> & {
  runtime: AppRuntime;
  publicApiUrl?: string;
  trustedProxyHops?: number;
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
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.path.join(".")).join(", "));
  }
  const runtime = resolveRuntime(parsed.data.NODE_ENV, parsed.data.NEXT_PUBLIC_ACT_RUNTIME);
  const publicApiUrl = parsePublicApiUrl(parsed.data.NEXT_PUBLIC_API_URL);
  const trustedProxyHops = parseTrustedProxyHops(parsed.data.TRUSTED_PROXY_HOPS);
  if (!runtime) {
    throw new Error("NODE_ENV");
  }
  return {
    ...parsed.data,
    runtime,
    publicApiUrl,
    trustedProxyHops,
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
