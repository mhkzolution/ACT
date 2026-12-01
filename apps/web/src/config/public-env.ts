export type PublicRuntime = "development" | "test" | "production";

export type PublicEnv = {
  runtime: PublicRuntime;
  apiUrl?: string;
};

type PublicEnvSource = {
  NEXT_PUBLIC_API_URL?: string;
  NEXT_PUBLIC_ACT_RUNTIME?: string;
};

// Next.js sets NODE_ENV=production for a local build, so the browser runtime is
// only the explicit NEXT_PUBLIC_ACT_RUNTIME value.
export function parsePublicEnv(source: PublicEnvSource): PublicEnv {
  const runtime = runtimeFrom(source.NEXT_PUBLIC_ACT_RUNTIME);
  const apiUrl = parseApiUrl(source.NEXT_PUBLIC_API_URL);
  if (runtime !== "production" && apiUrl?.startsWith("https://")) {
    throw new Error("NEXT_PUBLIC_ACT_RUNTIME");
  }
  if (runtime === "production" && !apiUrl?.startsWith("https://")) {
    throw new Error("NEXT_PUBLIC_API_URL");
  }
  return { runtime, apiUrl };
}

export function publicApiBaseUrl(source?: PublicEnvSource): string {
  const parsed = parsePublicEnv(
    source ?? {
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
      NEXT_PUBLIC_ACT_RUNTIME: process.env.NEXT_PUBLIC_ACT_RUNTIME,
    },
  );
  if (parsed.apiUrl) {
    return parsed.apiUrl;
  }
  if (parsed.runtime === "production") {
    throw new Error("NEXT_PUBLIC_API_URL");
  }
  return "http://localhost:3001";
}

function runtimeFrom(value: string | undefined): PublicRuntime {
  if (value === undefined || value === "") {
    return "development";
  }
  if (value === "development" || value === "test" || value === "production") {
    return value;
  }
  throw new Error("NEXT_PUBLIC_ACT_RUNTIME");
}

function parseApiUrl(value: string | undefined): string | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return value;
    }
  } catch {
    // Rejected below.
  }
  throw new Error("NEXT_PUBLIC_API_URL");
}
