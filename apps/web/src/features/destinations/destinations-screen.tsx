"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { Badge } from "@/components/ui/badge";
import { BackLink, PrimaryLink, ResetButton } from "@/components/ui/record-summary";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { publicApiBaseUrl } from "@/config/public-env";
import { DemoSummary } from "@/features/demo/demo-views";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type PermissionEffect = "manage" | "view" | "deny";

type Destination = {
  id: string;
  code: string;
  name: string;
  country: string;
  portCode: string | null;
  portName: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
  codeCapacityWarning?: CodeCapacityWarning;
};

type CodeCapacityWarning = {
  remaining: number;
};

type HistoryItem = {
  id: string;
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
  actorUserId: string;
  reason: string;
  createdAt: string;
};

type PoolItem = {
  id: string;
  status: "active" | "inactive";
  destinationCode: string;
  destinationName: string;
  country: string;
  portCode: string | null;
  portName: string | null;
};

type ScreenProps = {
  mode: "list" | "create" | "detail";
  destinationId?: string;
};

export function destinationFieldMessage(message: string): string | null {
  if (message === "Port code must be five letters or digits") {
    return "Port Code must be five letters or digits.";
  }
  if (message === "Port code does not match country") {
    return "Country cannot change while Port Code starts with a different country. Remove or correct Port Code first.";
  }
  if (message === "Port code already exists") {
    return "That Port Code is already used.";
  }
  if (message === "Destination code must be DST- followed by six digits") {
    return "Destination Code must stay DST- followed by six digits.";
  }
  return null;
}

export function DestinationsScreen({ mode, destinationId }: ScreenProps) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const permissions = session.data?.permissions ?? {};
  const role = session.data?.user?.role;
  const canUpdate = permits(role, permissions, "destination.create_update", "manage");
  const canEditCode = permits(role, permissions, "destination.code_update", "manage");
  const canViewHistory = permits(role, permissions, "destination_history.view", "view");

  if (!token) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Destinations</CardTitle>
        </CardHeader>
        <CardContent>
          <p>Sign in required.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="page-frame">
      <div className="page-heading">
        <div>
          <h1>Destinations</h1>
          <p className="page-lead">Ports used by monthly spare-space pools. Destination codes stay on the approved pattern.</p>
        </div>
        {mode !== "list" ? <BackLink href="/destinations" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/destinations/new">Create destination</PrimaryLink> : null}
      </div>
      {mode === "list" ? <DestinationList token={token} canSeeCodeWarning={canEditCode} /> : null}
      {mode === "create" && canUpdate ? <DestinationForm token={token} canSeeCodeWarning={canEditCode} /> : null}
      {mode === "create" && session.isSuccess && !canUpdate ? <p>You cannot create a destination.</p> : null}
      {mode === "detail" && destinationId ? (
        <DestinationDetail
          token={token}
          id={destinationId}
          canUpdate={canUpdate}
          canEditCode={canEditCode}
          canViewHistory={canViewHistory}
        />
      ) : null}
    </div>
  );
}

const destinationHelper = createDataColumns<Destination>();
const destinationColumns = destinationHelper.columns([
  destinationHelper.accessor("code", {
    header: "Code",
    cell: (info) => <Link href={`/destinations/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  destinationHelper.accessor("name", { header: "Name" }),
  destinationHelper.accessor("country", { header: "Country" }),
  destinationHelper.accessor("portCode", {
    header: "Port code",
    cell: (info) => info.getValue() ?? "—",
  }),
  destinationHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
]);

function DestinationList({ token, canSeeCodeWarning }: { token: string; canSeeCodeWarning: boolean }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["destinations", q, status, page],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      return api<{
        items: Destination[];
        page: number;
        total: number;
        codeCapacityWarning?: CodeCapacityWarning;
      }>(`/api/v1/destinations?${params.toString()}`, token);
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Destination list</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DemoSummary module="destinations" />
        <div className="table-toolbar">
          <label className="flex flex-col gap-1 text-sm">
            Search code, name, or port code
            <input className="border px-2 py-1" value={q} onChange={(event) => { setPage(1); setQ(event.target.value); }} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Status
            <select className="border px-2 py-1" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <ResetButton onClick={() => { setPage(1); setQ(""); setStatus(""); }} />
        </div>
        {canSeeCodeWarning && query.data?.codeCapacityWarning ? (
          <p role="status">
            Fewer than 1,000 destination codes remain. {query.data.codeCapacityWarning.remaining} codes are still available.
          </p>
        ) : null}
        {query.isLoading ? <p>Loading destinations.</p> : null}
        {query.isError ? (
          <div className="flex flex-col gap-2">
            <p>{errorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()}>Retry</button>
          </div>
        ) : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No destinations.</p> : null}
        <DataTable columns={destinationColumns} data={query.data?.items} minWidth="40rem" getRowId={(item) => item.id} />
        <div className="flex items-center gap-3">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {query.data?.page ?? page}</span>
          <button type="button" disabled={!query.data || page * 20 >= query.data.total} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      </CardContent>
    </Card>
  );
}

function DestinationForm({
  token,
  destination,
  canSeeCodeWarning = false,
}: {
  token: string;
  destination?: Destination;
  canSeeCodeWarning?: boolean;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(destination?.name ?? "");
  const [country, setCountry] = useState(destination?.country ?? "");
  const [portCode, setPortCode] = useState(destination?.portCode ?? "");
  const [portName, setPortName] = useState(destination?.portName ?? "");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        name,
        country,
        portCode: portCode.trim() ? portCode : null,
        portName: portName.trim() ? portName : null,
      };
      if (!destination) {
        return api<Destination & { codeCapacityWarning?: CodeCapacityWarning }>("/api/v1/destinations", token, {
          method: "POST",
          body,
        });
      }
      return api<Destination>(`/api/v1/destinations/${destination.id}`, token, {
        method: "PATCH",
        body: { ...body, reason, version: destination.version },
      });
    },
    onSuccess: async (saved) => {
      const warning =
        !destination && canSeeCodeWarning && saved.codeCapacityWarning
          ? ` Fewer than 1,000 destination codes remain. ${saved.codeCapacityWarning.remaining} codes are still available.`
          : "";
      setMessage(destination ? "Saved." : `Created ${saved.code}.${warning}`);
      await queryClient.invalidateQueries({ queryKey: ["destination", saved.id] });
      await queryClient.invalidateQueries({ queryKey: ["destinations"] });
    },
    onError: (error) => setMessage(destinationFieldMessage(errorMessage(error)) ?? errorMessage(error)),
  });
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); setMessage(null); mutation.mutate(); }}>
      <Field label="Destination Name" required value={name} onChange={setName} />
      <Field label="Country" required hint="ISO alpha-2" value={country} onChange={setCountry} />
      <Field label="Port Code" hint="Optional. Five characters. The first two must match Country." value={portCode} onChange={setPortCode} />
      <Field label="Port Name" hint="Optional" value={portName} onChange={setPortName} />
      {destination ? <Field label="Reason" required value={reason} onChange={setReason} /> : null}
      {message ? <p>{message}</p> : null}
      <button type="submit" disabled={mutation.isPending}>{destination ? "Save" : "Create"}</button>
    </form>
  );
}

function DestinationDetail({
  token,
  id,
  canUpdate,
  canEditCode,
  canViewHistory,
}: {
  token: string;
  id: string;
  canUpdate: boolean;
  canEditCode: boolean;
  canViewHistory: boolean;
}) {
  const destination = useQuery({
    queryKey: ["destination", id],
    retry: false,
    queryFn: () => api<Destination>(`/api/v1/destinations/${id}`, token),
  });
  const pools = useQuery({
    queryKey: ["destination-pools", id],
    retry: false,
    queryFn: () => api<{ items: PoolItem[] }>(`/api/v1/destinations/${id}/monthly-pool-references`, token),
  });
  if (destination.isError) {
    return <p>{errorMessage(destination.error)}</p>;
  }
  if (!destination.data) {
    return <p>Loading destination.</p>;
  }
  const record = destination.data;
  return (
    <div className="detail-layout">
      <Card>
        <CardHeader>
          <CardTitle>{record.code}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>Name: {record.name}</p>
          <p>Country: {record.country}</p>
          <p>Port Code: {record.portCode ?? "—"}</p>
          <p>Port Name: {record.portName ?? "—"}</p>
          <p>Status: <StatusBadge status={record.status} /></p>
        </CardContent>
      </Card>
      {canUpdate ? (
        <Card>
          <CardHeader><CardTitle>Edit destination</CardTitle></CardHeader>
          <CardContent><DestinationForm key={record.version} token={token} destination={record} /></CardContent>
        </Card>
      ) : null}
      {canEditCode ? <CodeEditor key={record.code} token={token} destination={record} /> : null}
      {canUpdate ? <StatusActions token={token} destination={record} /> : null}
      <Card>
        <CardHeader><CardTitle>Monthly pool references</CardTitle></CardHeader>
        <CardContent>
          {pools.isLoading ? <p>Loading monthly pool references.</p> : null}
          {pools.isError ? (
            <div className="flex flex-col gap-2">
              <p>{errorMessage(pools.error)}</p>
              <button type="button" onClick={() => void pools.refetch()}>Retry</button>
            </div>
          ) : null}
          {pools.isSuccess && pools.data.items.length === 0 ? <p>No monthly pool references.</p> : null}
          {pools.isSuccess ? pools.data.items.map((item) => (
            <p key={item.id}>
              {item.destinationCode} · {item.destinationName} · {item.country} · {item.portCode ?? "no port code"} · {item.portName ?? "no port name"} · pool {item.status}
            </p>
          )) : null}
        </CardContent>
      </Card>
      {canViewHistory ? <HistoryPanel token={token} id={id} /> : null}
    </div>
  );
}

function CodeEditor({ token, destination }: { token: string; destination: Destination }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(destination.code);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => api(`/api/v1/destinations/${destination.id}/code`, token, {
      method: "POST",
      body: { code, reason, version: destination.version },
    }),
    onSuccess: async () => {
      setMessage("Code saved.");
      await queryClient.invalidateQueries({ queryKey: ["destination", destination.id] });
    },
    onError: (error) => setMessage(destinationFieldMessage(errorMessage(error)) ?? errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader><CardTitle>Edit destination code</CardTitle></CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
          <Field label="Destination Code" required hint="Only the six digits can change." value={code} onChange={setCode} />
          <Field label="Reason" required value={reason} onChange={setReason} />
          {message ? <p>{message}</p> : null}
          <button type="submit">Save code</button>
        </form>
      </CardContent>
    </Card>
  );
}

function StatusActions({ token, destination }: { token: string; destination: Destination }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const preview = useQuery({
    queryKey: ["destination-inactivation", destination.id, destination.version],
    enabled: destination.status === "active",
    retry: false,
    queryFn: () => api<{ monthlyPoolCount: number }>(`/api/v1/destinations/${destination.id}/inactivation-preview`, token),
  });
  const mutation = useMutation({
    mutationFn: () => {
      const path = destination.status === "active" ? "inactivate" : "reactivate";
      return api(`/api/v1/destinations/${destination.id}/${path}`, token, {
        method: "POST",
        body: {
          reason,
          version: destination.version,
          ...(destination.status === "active" ? { confirm: true } : {}),
        },
      });
    },
    onSuccess: async () => {
      setMessage(destination.status === "active" ? "Destination inactivated." : "Destination reactivated.");
      await queryClient.invalidateQueries({ queryKey: ["destination", destination.id] });
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  const countReady = destination.status !== "active" || preview.isSuccess;
  return (
    <Card>
      <CardHeader><CardTitle>{destination.status === "active" ? "Inactivate" : "Reactivate"}</CardTitle></CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
          {destination.status === "active" && preview.isLoading ? <p>Loading Monthly Pool reference count.</p> : null}
          {destination.status === "active" && preview.isError ? (
            <div className="flex flex-col gap-2">
              <p>Reference count is unavailable.</p>
              <button type="button" onClick={() => void preview.refetch()}>Retry</button>
            </div>
          ) : null}
          {destination.status === "active" && preview.isSuccess ? (
            <p>
              {preview.data.monthlyPoolCount === 1
                ? "1 Monthly Pool reference uses this destination."
                : `${preview.data.monthlyPoolCount} Monthly Pool references use this destination.`}
              {" "}Inactivation keeps those references and does not change their status.
            </p>
          ) : null}
          <Field label="Reason" required value={reason} onChange={setReason} />
          {destination.status === "active" ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={!preview.isSuccess}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              I confirm inactivation
            </label>
          ) : null}
          {message ? <p>{message}</p> : null}
          <button type="submit" disabled={!countReady || (destination.status === "active" && !confirmed)}>
            {destination.status === "active" ? "Inactivate" : "Reactivate"}
          </button>
        </form>
      </CardContent>
    </Card>
  );
}

function HistoryPanel({ token, id }: { token: string; id: string }) {
  const history = useQuery({
    queryKey: ["destination-history", id],
    retry: false,
    queryFn: () => api<{ items: HistoryItem[] }>(`/api/v1/destinations/${id}/history`, token),
  });
  return (
    <Card className="detail-span">
      <CardHeader><CardTitle>History</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {history.isLoading ? <p>Loading history.</p> : null}
        {history.isError ? (
          <div className="flex flex-col gap-2">
            <p>{errorMessage(history.error)}</p>
            <button type="button" onClick={() => void history.refetch()}>Retry</button>
          </div>
        ) : null}
        {history.isSuccess && history.data.items.length === 0 ? <p className="history-empty">No history.</p> : null}
        {history.data?.items.map((item) => (
          <p key={item.id}>
            {item.fieldName}: {item.previousValue ?? "—"} → {item.newValue ?? "—"} · {item.reason} · {item.actorUserId} · {formatHistoryTime(item.createdAt)}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}

function formatHistoryTime(value: string): string {
  try {
    return formatBangkokDateTime(value);
  } catch {
    return value;
  }
}

function Field({
  label,
  value,
  onChange,
  required = false,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{label}{required ? " (required)" : " (optional)"}</span>
      <input className="border px-2 py-1" value={value} onChange={(event) => onChange(event.target.value)} required={required} />
      {hint ? <span>{hint}</span> : null}
    </label>
  );
}

function StatusBadge({ status }: { status: "active" | "inactive" }) {
  return <Badge variant={status === "active" ? "success" : "neutral"}>{status === "active" ? "Active" : "Inactive"}</Badge>;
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

async function api<T>(path: string, token: string | null, init?: { method?: string; body?: unknown }): Promise<T> {
  const demo = takeDemoGet<T>(path, init?.method);
  if (demo !== undefined) {
    return demo;
  }
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? "Request failed");
  }
  return response.json() as Promise<T>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}
