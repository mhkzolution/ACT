"use client";

import { getHealth } from "@act/api-client";
import { formatBangkokDateTime } from "@act/shared";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { publicApiBaseUrl } from "@/config/public-env";

export function HealthStatus() {
  const query = useQuery({
    queryKey: ["health"],
    retry: 1,
    retryDelay: 0,
    queryFn: () =>
      getHealth({
        baseUrl: publicApiBaseUrl(),
      }),
  });

  if (query.isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>ACT</CardTitle>
        </CardHeader>
        <CardContent>
          <p>API unavailable</p>
        </CardContent>
      </Card>
    );
  }

  if (!query.data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>ACT</CardTitle>
        </CardHeader>
        <CardContent>
          <p>Checking database</p>
        </CardContent>
      </Card>
    );
  }

  let bangkokTime: string;
  try {
    bangkokTime = formatBangkokDateTime(query.data.timestamp);
  } catch {
    bangkokTime = "";
  }

  const down = query.data.database === "down";

  return (
    <Card>
      <CardHeader>
        <CardTitle>ACT</CardTitle>
      </CardHeader>
      <CardContent>
        <Badge variant={down ? "destructive" : "default"}>
          {down ? "Database down" : "Database up"}
        </Badge>
        {bangkokTime ? (
          <p>
            <span>Bangkok time</span> <span>{bangkokTime}</span>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
