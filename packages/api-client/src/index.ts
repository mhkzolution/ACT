export type HealthResponse = {
  status: "ok" | "error";
  database: "up" | "down";
  timestamp: string;
};

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).length === 3 &&
    (record.status === "ok" || record.status === "error") &&
    (record.database === "up" || record.database === "down") &&
    typeof record.timestamp === "string"
  );
}

export async function getHealth(options: {
  baseUrl: string;
}): Promise<HealthResponse> {
  const response = await fetch(
    new URL("/api/v1/health", options.baseUrl),
  );
  const body: unknown = await response.json().catch(() => null);
  if ((response.status === 200 || response.status === 503) && isHealthResponse(body)) {
    return body;
  }
  throw new Error(`Health request failed with status ${response.status}`);
}
