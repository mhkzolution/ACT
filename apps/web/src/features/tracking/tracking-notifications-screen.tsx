"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { publicApiBaseUrl } from "@/config/public-env";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type PermissionEffect = "manage" | "view" | "deny";
type Notice = {
  id: string;
  situation: string;
  createdAt: string;
  readAt: string | null;
  containerId: string | null;
};

export function TrackingNotificationsScreen() {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const canView = permits(session.data?.user?.role, session.data?.permissions ?? {}, "tracking.view", "view");
  const list = useQuery({
    queryKey: ["tracking-notifications", token],
    enabled: Boolean(token) && canView,
    retry: false,
    queryFn: () => api<{ items: Notice[] }>("/api/v1/tracking-notifications", token),
  });

  const [error, setError] = useState<string | null>(null);
  async function markRead(id: string) {
    setError(null);
    try {
      await api(`/api/v1/tracking-notifications/${id}/read`, token, { method: "PATCH" });
      await list.refetch();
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
        <h1>Tracking notifications</h1>
        <Link href="/tracking">Back to tracking</Link>
      </div>
      <Card>
        <CardHeader><CardTitle>In-app notifications</CardTitle></CardHeader>
        <CardContent>
          {session.isSuccess && !canView ? <p>You cannot view tracking notifications.</p> : null}
          {list.isLoading ? <p>Loading notifications.</p> : null}
          {list.isError ? <p role="alert">{list.error instanceof Error ? list.error.message : "Request failed"}</p> : null}
          {error ? <p role="alert">{error}</p> : null}
          {list.isSuccess && list.data.items.length === 0 ? <p>No notifications.</p> : null}
          {list.isSuccess ? (
            <ul>
              {list.data.items.map((item) => (
                <li key={item.id}>
                  {item.situation} · {formatBangkokDateTime(item.createdAt)} · {item.readAt ? "Read" : "Unread"}
                  {item.readAt ? null : <button type="button" onClick={() => void markRead(item.id)}>Mark as read</button>}
                </li>
              ))}
            </ul>
          ) : null}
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

async function api<T>(path: string, token: string | null, options?: { method?: string }): Promise<T> {
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: options?.method ?? "GET",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (!response.ok) {
    throw new Error(body?.message ?? "Request failed");
  }
  return body as T;
}
