export type AbuseRedisState = "STARTING" | "RECOVERING" | "READY" | "FAILED";

export type RedisReadiness = Exclude<AbuseRedisState, "STARTING">;

export function assessRedisRecovery(info: string, pingOk: boolean): RedisReadiness {
  if (!pingOk) {
    return "FAILED";
  }
  const fields = parseRedisInfo(info);
  if (fields.loading === "1") {
    return "RECOVERING";
  }
  if (
    fields.loading !== "0" ||
    fields.aof_enabled !== "1" ||
    fields.aof_last_write_status !== "ok" ||
    fields.rdb_last_bgsave_status !== "ok"
  ) {
    return "FAILED";
  }
  return "READY";
}

function parseRedisInfo(info: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const raw of info.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || !line.includes(":")) {
      continue;
    }
    const separator = line.indexOf(":");
    fields[line.slice(0, separator)] = line.slice(separator + 1).trim();
  }
  return fields;
}
