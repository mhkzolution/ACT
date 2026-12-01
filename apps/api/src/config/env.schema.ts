import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url(),
  API_PORT: z.coerce.number().int().min(1).max(65535),
  WEB_ORIGIN: z.url(),
});

export type ApiEnv = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): ApiEnv {
  const parsed = envSchema.safeParse({
    DATABASE_URL: source.DATABASE_URL,
    API_PORT: source.API_PORT ?? "3001",
    WEB_ORIGIN: source.WEB_ORIGIN,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.path.join(".")).join(", "));
  }
  return parsed.data;
}
