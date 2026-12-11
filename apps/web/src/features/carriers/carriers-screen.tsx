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

type Carrier = {
  id: string;
  code: string;
  name: string;
  scac: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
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

type ScreenProps = {
  mode: "list" | "create" | "detail";
  carrierId?: string;
};

export function carrierFieldMessage(message: string): string | null {
  if (message === "Carrier code must be 1 to 32 letters, digits, or hyphens") {
    return "Carrier Code must be 1 to 32 letters, digits, or hyphens.";
  }
  if (message === "Carrier code already exists") {
    return "That Carrier Code is already used, including on an inactive carrier.";
  }
  if (message === "Carrier code cannot be changed") {
    return "Carrier Code cannot be changed after creation.";
  }
  if (message === "SCAC must be four letters or digits") {
    return "SCAC must be four letters or digits. This check does not prove official registration.";
  }
  if (message === "Email format is invalid") {
    return "Enter a valid email address.";
  }
  if (message === "Carrier name is required") {
    return "Carrier Name is required.";
  }
  return null;
}

export function CarriersScreen({ mode, carrierId }: ScreenProps) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const permissions = session.data?.permissions ?? {};
  const role = session.data?.user?.role;
  const canUpdate = permits(role, permissions, "carrier.create_update", "manage");
  const canViewHistory = permits(role, permissions, "carrier_history.view", "view");

  if (!token) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Carriers</CardTitle>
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
          <h1>Carriers</h1>
          <p className="page-lead">Ocean carriers used on vessels and spare-space pools.</p>
        </div>
        {mode !== "list" ? <BackLink href="/carriers" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/carriers/new">Create carrier</PrimaryLink> : null}
      </div>
      {mode === "list" ? <CarrierList token={token} /> : null}
      {mode === "create" && canUpdate ? <CarrierForm token={token} /> : null}
      {mode === "create" && session.isSuccess && !canUpdate ? <p>You cannot create a carrier.</p> : null}
      {mode === "detail" && carrierId ? (
        <CarrierDetail token={token} id={carrierId} canUpdate={canUpdate} canViewHistory={canViewHistory} />
      ) : null}
    </div>
  );
}

const carrierHelper = createDataColumns<Carrier>();
const carrierColumns = carrierHelper.columns([
  carrierHelper.accessor("code", {
    header: "Code",
    cell: (info) => <Link href={`/carriers/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  carrierHelper.accessor("name", { header: "Name" }),
  carrierHelper.accessor("scac", {
    header: "SCAC",
    cell: (info) => info.getValue() ?? "—",
  }),
  carrierHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
]);

function CarrierList({ token }: { token: string }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["carriers", q, status, page],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      return api<{ items: Carrier[]; page: number; total: number }>(`/api/v1/carriers?${params.toString()}`, token);
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Carrier list</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DemoSummary module="carriers" />
        <div className="table-toolbar">
          <label className="flex flex-col gap-1 text-sm">
            Search code, name, or SCAC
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
        {query.isLoading ? <p>Loading carriers.</p> : null}
        {query.isError ? (
          <div className="flex flex-col gap-2">
            <p>{errorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()}>Retry</button>
          </div>
        ) : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No carriers.</p> : null}
        <DataTable columns={carrierColumns} data={query.data?.items} minWidth="40rem" getRowId={(item) => item.id} />
        <div className="flex items-center gap-3">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {query.data?.page ?? page}</span>
          <button type="button" disabled={!query.data || page * 20 >= query.data.total} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      </CardContent>
    </Card>
  );
}

function CarrierForm({ token, carrier }: { token: string; carrier?: Carrier }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(carrier?.code ?? "");
  const [name, setName] = useState(carrier?.name ?? "");
  const [scac, setScac] = useState(carrier?.scac ?? "");
  const [contactName, setContactName] = useState(carrier?.contactName ?? "");
  const [email, setEmail] = useState(carrier?.email ?? "");
  const [phone, setPhone] = useState(carrier?.phone ?? "");
  const [address, setAddress] = useState(carrier?.address ?? "");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        name,
        scac: scac.trim() ? scac : null,
        contactName: contactName.trim() ? contactName : null,
        email: email.trim() ? email : null,
        phone: phone.trim() ? phone : null,
        address: address.trim() ? address : null,
      };
      if (!carrier) {
        return api<Carrier>("/api/v1/carriers", token, { method: "POST", body: { ...body, code } });
      }
      return api<Carrier>(`/api/v1/carriers/${carrier.id}`, token, {
        method: "PATCH",
        body: { ...body, reason, version: carrier.version },
      });
    },
    onSuccess: async (saved) => {
      setMessage(carrier ? "Saved." : `Created ${saved.code}.`);
      await queryClient.invalidateQueries({ queryKey: ["carrier", saved.id] });
      await queryClient.invalidateQueries({ queryKey: ["carriers"] });
    },
    onError: (error) => setMessage(carrierFieldMessage(errorMessage(error)) ?? errorMessage(error)),
  });
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); setMessage(null); mutation.mutate(); }}>
      {carrier ? (
        <p>Carrier Code: {carrier.code}. It cannot be changed.</p>
      ) : (
        <Field label="Carrier Code" required hint="Letters, digits, and hyphens. Stored in uppercase." value={code} onChange={setCode} />
      )}
      <Field label="Carrier Name" required value={name} onChange={setName} />
      <Field label="SCAC" hint="Optional. Four letters or digits. Syntax only, not official registration." value={scac} onChange={setScac} />
      <Field label="Contact Name" value={contactName} onChange={setContactName} />
      <Field label="Email" value={email} onChange={setEmail} />
      <Field label="Phone" value={phone} onChange={setPhone} />
      <label className="flex flex-col gap-1 text-sm">
        <span>Address (optional)</span>
        <textarea className="border px-2 py-1" value={address} onChange={(event) => setAddress(event.target.value)} />
      </label>
      {carrier ? <Field label="Reason" required value={reason} onChange={setReason} /> : null}
      {message ? <p>{message}</p> : null}
      <button type="submit" disabled={mutation.isPending}>{carrier ? "Save" : "Create"}</button>
    </form>
  );
}

function CarrierDetail({
  token,
  id,
  canUpdate,
  canViewHistory,
}: {
  token: string;
  id: string;
  canUpdate: boolean;
  canViewHistory: boolean;
}) {
  const carrier = useQuery({
    queryKey: ["carrier", id],
    retry: false,
    queryFn: () => api<Carrier>(`/api/v1/carriers/${id}`, token),
  });
  if (carrier.isLoading) {
    return <p>Loading carrier.</p>;
  }
  if (carrier.isError) {
    return (
      <div className="flex flex-col gap-2">
        <p>{errorMessage(carrier.error)}</p>
        <button type="button" onClick={() => void carrier.refetch()}>Retry</button>
      </div>
    );
  }
  const record = carrier.data;
  if (!record) {
    return null;
  }
  return (
    <div className="detail-layout">
      <Card>
        <CardHeader>
          <CardTitle>{record.code}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>{record.name}</p>
          <p>SCAC: {record.scac ?? "—"}</p>
          <p>Contact: {record.contactName ?? "—"}</p>
          <p>Email: {record.email ?? "—"}</p>
          <p>Phone: {record.phone ?? "—"}</p>
          <p>Address: {record.address ?? "—"}</p>
          <StatusBadge status={record.status} />
        </CardContent>
      </Card>
      {canUpdate ? (
        <Card>
          <CardHeader><CardTitle>Edit carrier</CardTitle></CardHeader>
          <CardContent><CarrierForm key={record.version} token={token} carrier={record} /></CardContent>
        </Card>
      ) : null}
      {canUpdate ? <StatusForm token={token} carrier={record} /> : null}
      {canViewHistory ? <HistoryPanel token={token} id={record.id} /> : null}
    </div>
  );
}

function StatusForm({ token, carrier }: { token: string; carrier: Carrier }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const preview = useQuery({
    queryKey: ["carrier-inactivation-preview", carrier.id],
    enabled: carrier.status === "active",
    retry: false,
    queryFn: () =>
      api<{ vesselCount: number }>(`/api/v1/carriers/${carrier.id}/inactivation-preview`, token),
  });
  const mutation = useMutation({
    mutationFn: () => {
      const action = carrier.status === "active" ? "inactivate" : "reactivate";
      return api<Carrier>(`/api/v1/carriers/${carrier.id}/${action}`, token, {
        method: "POST",
        body: {
          reason,
          version: carrier.version,
          ...(carrier.status === "active" ? { confirm: true } : {}),
        },
      });
    },
    onSuccess: async () => {
      setMessage(carrier.status === "active" ? "Inactivated." : "Reactivated.");
      setReason("");
      setConfirmed(false);
      await queryClient.invalidateQueries({ queryKey: ["carrier", carrier.id] });
      await queryClient.invalidateQueries({ queryKey: ["carrier-history", carrier.id] });
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{carrier.status === "active" ? "Inactivate" : "Reactivate"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); setMessage(null); mutation.mutate(); }}>
          {carrier.status === "active" ? (
            <div className="flex flex-col gap-2">
              {preview.isLoading ? <p>Loading vessel references.</p> : null}
              {preview.isError ? (
                <div className="flex flex-col gap-2">
                  <p>{errorMessage(preview.error)}</p>
                  <button type="button" onClick={() => void preview.refetch()}>Retry</button>
                </div>
              ) : null}
              {preview.isSuccess ? (
                <p>
                  {preview.data.vesselCount} {preview.data.vesselCount === 1 ? "vessel references" : "vessels reference"} this carrier.
                  The count includes active and inactive vessels.
                </p>
              ) : null}
              <p>
                Inactivation does not delete this carrier, does not delete or retarget its vessels, and does not change vessel or voyage status.
                Voyage counting is not available until Voyage Master exists.
              </p>
            </div>
          ) : (
            <p>Reactivation changes only this carrier. It does not reactivate a Vessel or Voyage.</p>
          )}
          <Field label="Reason" required value={reason} onChange={setReason} />
          {carrier.status === "active" ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              I confirm inactivation
            </label>
          ) : null}
          {message ? <p>{message}</p> : null}
          <button
            type="submit"
            disabled={
              mutation.isPending
              || (carrier.status === "active" && (!confirmed || !preview.isSuccess))
            }
          >
            {carrier.status === "active" ? "Inactivate" : "Reactivate"}
          </button>
        </form>
      </CardContent>
    </Card>
  );
}

function HistoryPanel({ token, id }: { token: string; id: string }) {
  const history = useQuery({
    queryKey: ["carrier-history", id],
    retry: false,
    queryFn: () => api<{ items: HistoryItem[] }>(`/api/v1/carriers/${id}/history`, token),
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
