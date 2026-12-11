"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { publicApiBaseUrl } from "@/config/public-env";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type PermissionEffect = "manage" | "view" | "deny";
type Setting = { situation: string; emailEnabled: boolean };

export function TrackingEmailSettingsScreen() {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const canManage = permits(session.data?.user?.role, session.data?.permissions ?? {}, "notification_settings.manage", "manage");
  const settings = useQuery({
    queryKey: ["tracking-email-settings", token],
    enabled: Boolean(token) && canManage,
    retry: false,
    queryFn: () => api<Setting[]>("/api/v1/tracking-email-settings", token),
  });
  const [error, setError] = useState<string | null>(null);

  async function update(situation: string, emailEnabled: boolean) {
    setError(null);
    try {
      await api("/api/v1/tracking-email-settings", token, {
        method: "PATCH",
        body: { situation, emailEnabled },
        idempotencyKey: crypto.randomUUID(),
      });
      await settings.refetch();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed");
    }
  }

  if (!token) {
    return <p>Sign in required.</p>;
  }
  return (
    <div className="page-frame">
      <div className="page-heading">
        <h1>Tracking email</h1>
        <Link href="/tracking">Back to tracking</Link>
      </div>
      <Card>
        <CardHeader><CardTitle>Email delivery</CardTitle></CardHeader>
        <CardContent>
          <p>In-app notifications stay on. No email provider is approved, so a send is recorded as failed and is not delivered.</p>
          {session.isSuccess && !canManage ? <p>You cannot manage notification settings.</p> : null}
          {settings.isLoading ? <p>Loading email settings.</p> : null}
          {settings.isError ? <p role="alert">{settings.error instanceof Error ? settings.error.message : "Request failed"}</p> : null}
          {settings.isSuccess ? settings.data.map((setting) => (
            <label key={setting.situation}>
              <input
                type="checkbox"
                checked={setting.emailEnabled}
                aria-label={setting.situation}
                onChange={(event) => void update(setting.situation, event.target.checked)}
              />
              {setting.situation}
            </label>
          )) : null}
          {error ? <p role="alert">{error}</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

function useBrowserToken(): string | null {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    try {
      setToken(readSession()?.accessToken ?? null);
    } catch {
      setToken(null);
    }
  }, []);
  return token;
}

async function api<T>(
  path: string,
  token: string | null,
  options?: { method?: string; body?: unknown; idempotencyKey?: string },
): Promise<T> {
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: options?.method ?? "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...(options?.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
    },
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (!response.ok) {
    throw new Error(body?.message ?? "Request failed");
  }
  return body as T;
}
