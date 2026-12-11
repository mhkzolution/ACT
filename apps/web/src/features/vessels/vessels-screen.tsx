"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { ActionText } from "@/components/ui/action-text";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { BackLink, PrimaryLink, ResetButton, SummaryGrid } from "@/components/ui/record-summary";
import { publicApiBaseUrl } from "@/config/public-env";
import { demoVoyagesForVessel } from "@/features/demo/catalog";
import { isDemoDatasetEnabled } from "@/features/demo/demo-mode";
import { DemoSummary } from "@/features/demo/demo-views";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type PermissionEffect = "manage" | "view" | "deny";

type CarrierSummary = {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
};

type Vessel = {
  id: string;
  code: string;
  name: string;
  carrier: CarrierSummary;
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
  vesselId?: string;
};

export function vesselFieldMessage(message: string): string | null {
  if (message === "Vessel code must be 1 to 32 letters, digits, or hyphens") {
    return "Vessel Code must be 1 to 32 letters, digits, or hyphens.";
  }
  if (message === "Vessel code already exists") {
    return "That Vessel Code is already used, including on an inactive vessel.";
  }
  if (message === "Vessel name is required") {
    return "Vessel Name is required.";
  }
  if (message === "Carrier is required") {
    return "Choose an active carrier.";
  }
  if (message === "Carrier is inactive") {
    return "An inactive carrier cannot be selected for a new vessel.";
  }
  if (message === "Carrier cannot be changed") {
    return "Carrier cannot be changed after the vessel is created.";
  }
  if (message === "Carrier not found") {
    return "That carrier does not exist.";
  }
  return null;
}

export function VesselsScreen({ mode, vesselId }: ScreenProps) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const permissions = session.data?.permissions ?? {};
  const role = session.data?.user?.role;
  const canUpdate = permits(role, permissions, "vessel.create_update", "manage");
  const canViewHistory = permits(role, permissions, "vessel_history.view", "view");

  if (!token) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Vessels</CardTitle>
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
          <h1>Vessels</h1>
          <p className="page-lead">Vessels and the carrier that operates each one. Inactive vessels stay on record.</p>
        </div>
        {mode !== "list" ? <BackLink href="/vessels" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/vessels/new">Create vessel</PrimaryLink> : null}
      </div>
      {mode === "list" ? <VesselList token={token} /> : null}
      {mode === "create" && canUpdate ? <VesselForm token={token} /> : null}
      {mode === "create" && session.isSuccess && !canUpdate ? <p>You cannot create a vessel.</p> : null}
      {mode === "detail" && vesselId ? (
        <VesselDetail token={token} id={vesselId} canUpdate={canUpdate} canViewHistory={canViewHistory} />
      ) : null}
    </div>
  );
}

const vesselHelper = createDataColumns<Vessel>();
const vesselColumns = vesselHelper.columns([
  vesselHelper.accessor("code", {
    header: "Code",
    cell: (info) => <Link href={`/vessels/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  vesselHelper.accessor("name", { header: "Name" }),
  vesselHelper.display({
    id: "carrier",
    header: "Carrier",
    cell: (info) => `${info.row.original.carrier.code} · ${info.row.original.carrier.name}`,
  }),
  vesselHelper.display({
    id: "carrierStatus",
    header: "Carrier status",
    cell: (info) => <StatusBadge status={info.row.original.carrier.status} />,
  }),
  vesselHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
]);

function VesselList({ token }: { token: string }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [carrierId, setCarrierId] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["vessels", q, status, carrierId, page],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (carrierId) params.set("carrierId", carrierId);
      return api<{ items: Vessel[]; page: number; total: number }>(`/api/v1/vessels?${params.toString()}`, token);
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vessel list</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DemoSummary module="vessels" />
        <div className="table-toolbar">
          <label className="flex flex-col gap-1 text-sm">
            Search code, name, or carrier
            <input className="border px-2 py-1" value={q} onChange={(event) => { setPage(1); setQ(event.target.value); }} />
          </label>
          <label className="toolbar-field flex flex-col gap-1 text-sm">
            Status
            <select className="border px-2 py-1" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <ResetButton onClick={() => { setPage(1); setQ(""); setStatus(""); setCarrierId(""); }} />
        </div>
        <CarrierChooser
          token={token}
          activeOnly={false}
          selectedId={carrierId}
          onSelect={(id) => { setPage(1); setCarrierId(id); }}
        />
        {query.isLoading ? <p>Loading vessels.</p> : null}
        {query.isError ? (
          <div className="flex flex-col gap-2">
            <p>{errorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()}><ActionText icon="retry">Retry</ActionText></button>
          </div>
        ) : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No vessels.</p> : null}
        <DataTable columns={vesselColumns} data={query.data?.items} minWidth="40rem" getRowId={(item) => item.id} />
        <div className="flex items-center gap-3">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {query.data?.page ?? page}</span>
          <button type="button" disabled={!query.data || page * 20 >= query.data.total} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      </CardContent>
    </Card>
  );
}

function VesselForm({ token, vessel }: { token: string; vessel?: Vessel }) {
  const [code, setCode] = useState(vessel?.code ?? "");
  const [name, setName] = useState(vessel?.name ?? "");
  const [carrierId, setCarrierId] = useState(vessel?.carrier.id ?? "");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      if (vessel) {
        return api<Vessel>(`/api/v1/vessels/${vessel.id}`, token, {
          method: "PATCH",
          body: { code, name, reason, version: vessel.version },
        });
      }
      return api<Vessel>("/api/v1/vessels", token, {
        method: "POST",
        body: { code, name, carrierId },
      });
    },
    onSuccess: (saved) => {
      window.location.assign(`/vessels/${saved.id}`);
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{vessel ? "Edit vessel" : "New vessel"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            setMessage(null);
            mutation.mutate();
          }}
        >
          <Field label="Vessel Code" required value={code} onChange={setCode} />
          <Field label="Vessel Name" required value={name} onChange={setName} />
          {vessel ? (
            <p className="text-sm">
              Carrier {vessel.carrier.code} · {vessel.carrier.name} cannot be changed after creation.
              <StatusBadge status={vessel.carrier.status} />
            </p>
          ) : (
            <CarrierChooser token={token} activeOnly selectedId={carrierId} onSelect={setCarrierId} />
          )}
          {vessel ? <Field label="Reason" required value={reason} onChange={setReason} /> : null}
          {message ? <p>{vesselFieldMessage(message) ?? message}</p> : null}
          <button className="span-2 w-fit" type="submit" disabled={mutation.isPending}>{vessel ? <ActionText icon="save">Save</ActionText> : <ActionText icon="create">Create</ActionText>}</button>
        </form>
      </CardContent>
    </Card>
  );
}

function VesselDetail({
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
  const vessel = useQuery({
    queryKey: ["vessel", id],
    retry: false,
    queryFn: () => api<Vessel>(`/api/v1/vessels/${id}`, token),
  });
  if (vessel.isLoading) {
    return <p>Loading vessel.</p>;
  }
  if (vessel.isError) {
    return (
      <div className="flex flex-col gap-2">
        <p>{errorMessage(vessel.error)}</p>
        <button type="button" onClick={() => void vessel.refetch()}>Retry</button>
      </div>
    );
  }
  const record = vessel.data;
  if (!record) {
    return null;
  }
  return (
    <div className="detail-layout">
      <Card>
        <CardHeader>
          <CardTitle>{record.name}</CardTitle>
        </CardHeader>
        <CardContent className="record-facts text-sm">
          <p><span className="fact-label">Vessel code</span>{record.code}</p>
          <p><span className="fact-label">Carrier</span>{record.carrier.code} · {record.carrier.name}</p>
          <p><span className="fact-label">Carrier status</span><StatusBadge status={record.carrier.status} /></p>
          <p><span className="fact-label">Status</span><StatusBadge status={record.status} /></p>
        </CardContent>
      </Card>
      <div className="flex flex-col gap-4">
        {canUpdate ? <VesselForm key={record.version} token={token} vessel={record} /> : null}
        {canUpdate ? <StatusForm token={token} vessel={record} /> : null}
      </div>
      <VesselVoyageOverview vesselId={record.id} />
      {canViewHistory ? <HistoryPanel token={token} id={record.id} /> : null}
    </div>
  );
}

function StatusForm({ token, vessel }: { token: string; vessel: Vessel }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const preview = useQuery({
    queryKey: ["vessel-inactivation-preview", vessel.id],
    enabled: vessel.status === "active",
    retry: false,
    queryFn: () =>
      api<{ voyageCount: number }>(`/api/v1/vessels/${vessel.id}/inactivation-preview`, token),
  });
  const mutation = useMutation({
    mutationFn: () => {
      const action = vessel.status === "active" ? "inactivate" : "reactivate";
      return api<Vessel>(`/api/v1/vessels/${vessel.id}/${action}`, token, {
        method: "POST",
        body: {
          reason,
          version: vessel.version,
          ...(vessel.status === "active" ? { confirm: true } : {}),
        },
      });
    },
    onSuccess: async () => {
      setMessage(vessel.status === "active" ? "Inactivated." : "Reactivated.");
      setReason("");
      setConfirmed(false);
      await queryClient.invalidateQueries({ queryKey: ["vessel", vessel.id] });
      await queryClient.invalidateQueries({ queryKey: ["vessel-history", vessel.id] });
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{vessel.status === "active" ? "Inactivate" : "Reactivate"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); setMessage(null); mutation.mutate(); }}>
          {vessel.status === "active" ? (
            <div className="flex flex-col gap-2">
              {preview.isLoading ? <p>Loading voyage references.</p> : null}
              {preview.isError ? (
                <div className="flex flex-col gap-2">
                  <p>{errorMessage(preview.error)}</p>
                  <button type="button" onClick={() => void preview.refetch()}>Retry</button>
                </div>
              ) : null}
              {preview.isSuccess && Number.isInteger(preview.data.voyageCount) ? (
                <p>
                  {preview.data.voyageCount} {preview.data.voyageCount === 1 ? "voyage references" : "voyages reference"} this vessel.
                  The count includes active and inactive voyages.
                </p>
              ) : null}
              <p>
                Inactivation does not delete this vessel and does not change voyage status.
                Booking, Cut-off, and allocation counts are not available.
              </p>
            </div>
          ) : (
            <p>Reactivation changes only this vessel. It does not reactivate a Voyage.</p>
          )}
          <Field label="Reason" required value={reason} onChange={setReason} />
          {vessel.status === "active" ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              I confirm inactivation
            </label>
          ) : null}
          {message ? <p>{message}</p> : null}
          <button
            type="submit"
            className={vessel.status === "active" ? "btn-danger w-fit" : "w-fit"}
            disabled={
              mutation.isPending
              || (vessel.status === "active" && (!confirmed || !preview.isSuccess))
            }
          >
            {vessel.status === "active" ? <ActionText icon="cancel">Inactivate</ActionText> : <ActionText icon="confirm">Reactivate</ActionText>}
          </button>
        </form>
      </CardContent>
    </Card>
  );
}

function VesselVoyageOverview({ vesselId }: { vesselId: string }) {
  if (!isDemoDatasetEnabled()) {
    return null;
  }
  const rows = demoVoyagesForVessel(vesselId);
  if (rows.length === 0) {
    return null;
  }
  const active = rows.filter((item) => item.status === "active").length;
  return (
    <Card className="detail-span">
      <CardHeader><CardTitle>Voyage overview</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3">
        <SummaryGrid items={[
          { label: "Total voyages", value: rows.length },
          { label: "Active voyages", value: active },
          { label: "Inactive voyages", value: rows.length - active },
        ]} />
        <DataTable
          columns={voyageOverviewColumns}
          data={rows.slice(0, 6)}
          getRowId={(item) => item.id}
          label="Recent voyages"
        />
      </CardContent>
    </Card>
  );
}

const voyageOverviewHelper = createDataColumns<ReturnType<typeof demoVoyagesForVessel>[number]>();
const voyageOverviewColumns = voyageOverviewHelper.columns([
  voyageOverviewHelper.accessor("voyageNumber", {
    header: "Voyage number",
    cell: (info) => <Link href={`/voyages/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  voyageOverviewHelper.accessor("etd", {
    header: "ETD",
    cell: (info) => {
      const etd = info.getValue();
      return etd ? formatHistoryTime(etd) : "—";
    },
  }),
  voyageOverviewHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
]);

function HistoryPanel({ token, id }: { token: string; id: string }) {
  const history = useQuery({
    queryKey: ["vessel-history", id],
    retry: false,
    queryFn: () => api<{ items: HistoryItem[] }>(`/api/v1/vessels/${id}/history`, token),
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

function CarrierChooser({
  token,
  activeOnly,
  selectedId,
  onSelect,
}: {
  token: string;
  activeOnly: boolean;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const query = useQuery({
    queryKey: ["vessel-carrier-choices", activeOnly, q],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: "1", limit: "20" });
      if (q.trim()) params.set("q", q.trim());
      if (activeOnly) params.set("status", "active");
      return api<{ items: CarrierSummary[] }>(`/api/v1/carriers?${params.toString()}`, token);
    },
  });
  return (
    <div className="choice-filter span-2 text-sm">
      <label className="toolbar-search flex flex-col gap-1">
        {activeOnly ? "Active carrier (required)" : "Filter by carrier"}
        <input className="border px-2 py-1" value={q} onChange={(event) => setQ(event.target.value)} />
      </label>
      {query.isLoading ? <p>Loading carriers.</p> : null}
      {query.isError ? <p>{errorMessage(query.error)}</p> : null}
      {query.isSuccess && query.data.items.length === 0 ? <p>No carriers.</p> : null}
      <div className="choice-row">
        {activeOnly ? null : (
          <button type="button" onClick={() => onSelect("")}>All carriers</button>
        )}
        {query.data?.items.map((carrier) => (
          <button
            type="button"
            key={carrier.id}
            onClick={() => onSelect(carrier.id)}
            aria-pressed={selectedId === carrier.id}
          >
            {carrier.code} · {carrier.name} · {carrier.status === "active" ? "Active" : "Inactive"}
          </button>
        ))}
      </div>
    </div>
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
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{label}{required ? " (required)" : " (optional)"}</span>
      <input className="border px-2 py-1" value={value} onChange={(event) => onChange(event.target.value)} required={required} />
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
