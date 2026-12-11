"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { ActionText } from "@/components/ui/action-text";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { BackLink, PrimaryLink, ResetButton } from "@/components/ui/record-summary";
import { publicApiBaseUrl } from "@/config/public-env";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";
import { CutoffPanel } from "@/features/cut-offs/cutoff-panel";
import { DemoCutoffBoard, DemoSummary } from "@/features/demo/demo-views";

type PermissionEffect = "manage" | "view" | "deny";

type CarrierSummary = {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
};

type VesselSummary = {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
  carrier: CarrierSummary;
};

type Voyage = {
  id: string;
  voyageNumber: string;
  vessel: VesselSummary;
  etd: string | null;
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
  voyageId?: string;
};

export function voyageFieldMessage(message: string): string | null {
  if (message === "Voyage number must be 1 to 16 letters or digits") {
    return "Voyage Number must be 1 to 16 letters or digits.";
  }
  if (message === "Voyage number already exists") {
    return "That Voyage Number is already used on this vessel, including on an inactive voyage.";
  }
  if (message === "Vessel is required") {
    return "Choose an active vessel whose carrier is active.";
  }
  if (message === "Vessel is inactive") {
    return "An inactive vessel cannot be selected for a new voyage.";
  }
  if (message === "Carrier is inactive") {
    return "A vessel whose carrier is inactive cannot be selected for a new voyage.";
  }
  if (message === "Vessel cannot be changed") {
    return "Vessel cannot be changed after the voyage is created.";
  }
  if (message === "ETD format is invalid") {
    return "Enter an ETD date and time.";
  }
  if (message === "ETD cannot be cleared while a space allocation exists") {
    return "ETD cannot be cleared while a space allocation exists.";
  }
  return null;
}

export function VoyagesScreen({ mode, voyageId }: ScreenProps) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const permissions = session.data?.permissions ?? {};
  const role = session.data?.user?.role;
  const canUpdate = permits(role, permissions, "voyage.create_update", "manage");
  const canReplace = canUpdate && permits(role, permissions, "spare_space.update", "manage");
  const canViewHistory = permits(role, permissions, "voyage_history.view", "view");
  const canCreateCutoff = permits(role, permissions, "cutoff.create", "manage");
  const canUpdateCutoff = permits(role, permissions, "cutoff.update", "manage");
  const canDeleteCutoff = permits(role, permissions, "cutoff.delete", "manage");

  if (!token) {
    return (
      <Card>
        <CardHeader><CardTitle>Voyages</CardTitle></CardHeader>
        <CardContent><p>Sign in required.</p></CardContent>
      </Card>
    );
  }

  return (
    <div className="page-frame">
      <div className="page-heading">
        <div>
          <h1>Voyages</h1>
          <p className="page-lead">Sailings, ETD, and the cut-off records stored on each voyage.</p>
        </div>
        {mode !== "list" ? <BackLink href="/voyages" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/voyages/new">Create voyage</PrimaryLink> : null}
      </div>
      {mode === "list" ? (
        <>
          <VoyageList token={token} />
          <DemoCutoffBoard />
        </>
      ) : null}
      {mode === "create" && canUpdate ? <VoyageForm token={token} /> : null}
      {mode === "create" && session.isSuccess && !canUpdate ? <p>You cannot create a voyage.</p> : null}
      {mode === "detail" && voyageId ? (
        <VoyageDetail
          token={token}
          id={voyageId}
          canUpdate={canUpdate}
          canReplace={canReplace}
          canViewHistory={canViewHistory}
          canCreateCutoff={canCreateCutoff}
          canUpdateCutoff={canUpdateCutoff}
          canDeleteCutoff={canDeleteCutoff}
        />
      ) : null}
    </div>
  );
}

const voyageHelper = createDataColumns<Voyage>();
const voyageColumns = voyageHelper.columns([
  voyageHelper.accessor("voyageNumber", {
    header: "Number",
    cell: (info) => <Link href={`/voyages/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  voyageHelper.display({
    id: "vessel",
    header: "Vessel",
    cell: (info) => `${info.row.original.vessel.code} · ${info.row.original.vessel.name}`,
  }),
  voyageHelper.display({
    id: "carrier",
    header: "Carrier",
    cell: (info) => `${info.row.original.vessel.carrier.code} · ${info.row.original.vessel.carrier.name}`,
  }),
  voyageHelper.accessor("etd", {
    header: "ETD",
    cell: (info) => {
      const etd = info.getValue();
      return etd ? formatHistoryTime(etd) : "—";
    },
  }),
  voyageHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
]);

function VoyageList({ token }: { token: string }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [vesselId, setVesselId] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["voyages", q, status, vesselId, page],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (vesselId) params.set("vesselId", vesselId);
      return api<{ items: Voyage[]; page: number; total: number }>(`/api/v1/voyages?${params.toString()}`, token);
    },
  });
  return (
    <Card>
      <CardHeader><CardTitle>Voyage list</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DemoSummary module="voyages" />
        <div className="table-toolbar">
          <label className="flex flex-col gap-1 text-sm">
            Search number, vessel, or carrier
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
          <ResetButton onClick={() => { setPage(1); setQ(""); setStatus(""); setVesselId(""); }} />
        </div>
        <VesselChooser token={token} eligibleOnly={false} selectedId={vesselId} onSelect={(id) => { setPage(1); setVesselId(id); }} />
        {query.isLoading ? <p>Loading voyages.</p> : null}
        {query.isError ? (
          <div className="flex flex-col gap-2">
            <p>{errorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()}><ActionText icon="retry">Retry</ActionText></button>
          </div>
        ) : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No voyages.</p> : null}
        <DataTable columns={voyageColumns} data={query.data?.items} minWidth="48rem" getRowId={(item) => item.id} />
        <div className="flex items-center gap-3">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {query.data?.page ?? page}</span>
          <button type="button" disabled={!query.data || page * 20 >= query.data.total} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      </CardContent>
    </Card>
  );
}

function VoyageForm({ token, voyage }: { token: string; voyage?: Voyage }) {
  const [voyageNumber, setVoyageNumber] = useState(voyage?.voyageNumber ?? "");
  const [vesselId, setVesselId] = useState(voyage?.vessel.id ?? "");
  const [etd, setEtd] = useState(voyage?.etd ? utcToBangkokInput(voyage.etd) : "");
  const [clearEtd, setClearEtd] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      if (voyage) {
        return api<Voyage>(`/api/v1/voyages/${voyage.id}`, token, {
          method: "PATCH",
            body: {
            voyageNumber,
            ...etdUpdateField(voyage.etd, etd, clearEtd),
            reason,
            version: voyage.version,
          },
        });
      }
      return api<Voyage>("/api/v1/voyages", token, {
        method: "POST",
        body: {
          voyageNumber,
          vesselId,
          ...(etd ? { etd: bangkokInputToUtc(etd) } : {}),
        },
      });
    },
    onSuccess: (saved) => {
      window.location.assign(`/voyages/${saved.id}`);
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader><CardTitle>{voyage ? "Edit voyage" : "New voyage"}</CardTitle></CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); setMessage(null); mutation.mutate(); }}>
          <Field label="Voyage Number" required value={voyageNumber} onChange={setVoyageNumber} />
          <label className="flex flex-col gap-1 text-sm">
            <span>ETD (Asia/Bangkok) (optional)</span>
            <input className="border px-2 py-1" type="datetime-local" value={etd} onChange={(event) => setEtd(event.target.value)} disabled={clearEtd} />
          </label>
          {voyage ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={clearEtd} onChange={(event) => setClearEtd(event.target.checked)} />
              Clear ETD
            </label>
          ) : null}
          {voyage ? (
            <p className="text-sm">
              Vessel {voyage.vessel.code} · {voyage.vessel.name} cannot be changed after creation.
              Carrier {voyage.vessel.carrier.code} · {voyage.vessel.carrier.name} is derived through the vessel.
            </p>
          ) : (
            <VesselChooser token={token} eligibleOnly selectedId={vesselId} onSelect={setVesselId} />
          )}
          {voyage ? <Field label="Reason" required value={reason} onChange={setReason} /> : null}
          {message ? <p>{voyageFieldMessage(message) ?? message}</p> : null}
          <button className="span-2 w-fit" type="submit" disabled={mutation.isPending}>{voyage ? <ActionText icon="save">Save</ActionText> : <ActionText icon="create">Create</ActionText>}</button>
        </form>
      </CardContent>
    </Card>
  );
}

function VoyageDetail({
  token,
  id,
  canUpdate,
  canReplace,
  canViewHistory,
  canCreateCutoff,
  canUpdateCutoff,
  canDeleteCutoff,
}: {
  token: string;
  id: string;
  canUpdate: boolean;
  canReplace: boolean;
  canViewHistory: boolean;
  canCreateCutoff: boolean;
  canUpdateCutoff: boolean;
  canDeleteCutoff: boolean;
}) {
  const voyage = useQuery({
    queryKey: ["voyage", id],
    retry: false,
    queryFn: () => api<Voyage>(`/api/v1/voyages/${id}`, token),
  });
  if (voyage.isLoading) return <p>Loading voyage.</p>;
  if (voyage.isError) {
    return (
      <div className="flex flex-col gap-2">
        <p>{errorMessage(voyage.error)}</p>
        <button type="button" onClick={() => void voyage.refetch()}><ActionText icon="retry">Retry</ActionText></button>
      </div>
    );
  }
  const record = voyage.data;
  if (!record) return null;
  return (
    <div className="detail-layout">
      <Card>
        <CardHeader><CardTitle>{record.voyageNumber}</CardTitle></CardHeader>
        <CardContent className="record-facts text-sm">
          <p><span className="fact-label">Vessel</span>{record.vessel.code} · {record.vessel.name}</p>
          <p><span className="fact-label">Vessel status</span><StatusBadge status={record.vessel.status} /></p>
          <p><span className="fact-label">Carrier</span>{record.vessel.carrier.code} · {record.vessel.carrier.name}</p>
          <p><span className="fact-label">Carrier status</span><StatusBadge status={record.vessel.carrier.status} /></p>
          <p><span className="fact-label">ETD</span>{record.etd ? `${formatHistoryTime(record.etd)} Asia/Bangkok` : "—"}</p>
          <p><span className="fact-label">Status</span><StatusBadge status={record.status} /></p>
        </CardContent>
      </Card>
      <div className="flex flex-col gap-4">
        {canUpdate ? <VoyageForm key={`${record.version}-${record.etd ?? "none"}`} token={token} voyage={record} /> : null}
        {canUpdate ? <StatusForm token={token} voyage={record} /> : null}
        {canReplace ? <ReplacementForm token={token} voyage={record} /> : null}
      </div>
      <div className="detail-span">
      <CutoffPanel
        token={token}
        voyageId={record.id}
        voyageActive={record.status === "active"}
        canCreate={canCreateCutoff}
        canUpdate={canUpdateCutoff}
        canDelete={canDeleteCutoff}
      />
      </div>
      {canViewHistory ? <HistoryPanel token={token} id={record.id} /> : null}
    </div>
  );
}

function ReplacementForm({ token, voyage }: { token: string; voyage: Voyage }) {
  const queryClient = useQueryClient();
  const [targetVoyageId, setTargetVoyageId] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const [signed, setSigned] = useState("");
  const choices = useQuery({
    queryKey: ["voyages", "replacement", voyage.id],
    retry: false,
    queryFn: () => api<{ items: Voyage[] }>("/api/v1/voyages?page=1&limit=100", token),
  });
  const signature = `${targetVoyageId}\n${reason}\n${voyage.version}`;
  const mutation = useMutation({
    mutationFn: (key: string) => api(`/api/v1/voyages/${voyage.id}/replacement`, token, {
      method: "POST",
      body: { targetVoyageId, reason, version: voyage.version },
      headers: { "Idempotency-Key": key },
    }),
    onSuccess: async () => {
      setMessage("Allocations moved.");
      setReason("");
      setTargetVoyageId("");
      setSubmissionKey(null);
      setSigned("");
      await queryClient.invalidateQueries({ queryKey: ["voyage", voyage.id] });
      await queryClient.invalidateQueries({ queryKey: ["voyage-history", voyage.id] });
      await queryClient.invalidateQueries({ queryKey: ["voyages"] });
      await queryClient.invalidateQueries({ queryKey: ["monthly-pool"] });
      await queryClient.invalidateQueries({ queryKey: ["monthly-pools"] });
      await queryClient.invalidateQueries({ queryKey: ["spare-booking"] });
      await queryClient.invalidateQueries({ queryKey: ["spare-bookings"] });
    },
    onError: (cause) => setMessage(errorMessage(cause)),
  });
  const targets = (choices.data?.items ?? []).filter((item) => item.id !== voyage.id);
  return (
    <Card>
      <CardHeader><CardTitle>Replace voyage allocations</CardTitle></CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setMessage(null);
            const key = signed === signature && submissionKey ? submissionKey : crypto.randomUUID();
            setSigned(signature);
            setSubmissionKey(key);
            mutation.mutate(key);
          }}
        >
          <p>
            This moves every allocation on this voyage to the target voyage: reserved, confirmed, and released.
            Allocation identity, quantity, container type, status, monthly pool, spare booking, and any actual-booking link stay.
            The target voyage must use the same carrier as each pool. ETD stays on the voyage record and is not copied onto the allocation.
          </p>
          <label className="flex flex-col gap-1 text-sm">
            Target voyage
            <select className="border px-2 py-1" value={targetVoyageId} onChange={(event) => setTargetVoyageId(event.target.value)}>
              <option value="">Select a voyage</option>
              {targets.map((item) => (
                <option key={item.id} value={item.id}>{item.voyageNumber}{item.vessel?.carrier?.code ? ` · ${item.vessel.carrier.code}` : ""}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Replacement reason
            <input className="border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          {message ? <p role="alert">{message}</p> : null}
          <button type="submit" disabled={mutation.isPending || reason.trim().length === 0 || targetVoyageId.length === 0}>
            <ActionText icon="confirm">Replace allocations</ActionText>
          </button>
        </form>
      </CardContent>
    </Card>
  );
}

function StatusForm({ token, voyage }: { token: string; voyage: Voyage }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      const action = voyage.status === "active" ? "inactivate" : "reactivate";
      return api<Voyage>(`/api/v1/voyages/${voyage.id}/${action}`, token, {
        method: "POST",
        body: {
          reason,
          version: voyage.version,
          ...(voyage.status === "active" ? { confirm: true } : {}),
        },
      });
    },
    onSuccess: async () => {
      setMessage(voyage.status === "active" ? "Inactivated." : "Reactivated.");
      setReason("");
      setConfirmed(false);
      await queryClient.invalidateQueries({ queryKey: ["voyage", voyage.id] });
      await queryClient.invalidateQueries({ queryKey: ["voyage-history", voyage.id] });
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader><CardTitle>{voyage.status === "active" ? "Inactivate" : "Reactivate"}</CardTitle></CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); setMessage(null); mutation.mutate(); }}>
          {voyage.status === "active" ? (
            <p>
              Inactivation does not delete this voyage. Existing relationships stay linked.
              Booking, Cut-off, and allocation counts are not available.
            </p>
          ) : (
            <p>Reactivation changes only this voyage. It does not change the Vessel or Carrier.</p>
          )}
          <Field label="Reason" required value={reason} onChange={setReason} />
          {voyage.status === "active" ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              I confirm inactivation
            </label>
          ) : null}
          {message ? <p>{message}</p> : null}
          <button type="submit" className={voyage.status === "active" ? "btn-danger w-fit" : "w-fit"} disabled={mutation.isPending || (voyage.status === "active" && !confirmed)}>
            {voyage.status === "active" ? <ActionText icon="cancel">Inactivate</ActionText> : <ActionText icon="confirm">Reactivate</ActionText>}
          </button>
        </form>
      </CardContent>
    </Card>
  );
}

function HistoryPanel({ token, id }: { token: string; id: string }) {
  const history = useQuery({
    queryKey: ["voyage-history", id],
    retry: false,
    queryFn: () => api<{ items: HistoryItem[] }>(`/api/v1/voyages/${id}/history`, token),
  });
  return (
    <Card className="detail-span">
      <CardHeader><CardTitle>History</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {history.isLoading ? <p>Loading history.</p> : null}
        {history.isError ? (
          <div className="flex flex-col gap-2">
            <p>{errorMessage(history.error)}</p>
            <button type="button" onClick={() => void history.refetch()}><ActionText icon="retry">Retry</ActionText></button>
          </div>
        ) : null}
        {history.isSuccess && history.data.items.length === 0 ? <p className="history-empty">No history.</p> : null}
        {history.data?.items.map((item) => (
          <p key={item.id}>
            {item.fieldName}: {showHistoryValue(item.fieldName, item.previousValue)} → {showHistoryValue(item.fieldName, item.newValue)} · {item.reason} · {item.actorUserId} · {formatHistoryTime(item.createdAt)}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}

function VesselChooser({
  token,
  eligibleOnly,
  selectedId,
  onSelect,
}: {
  token: string;
  eligibleOnly: boolean;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const query = useQuery({
    queryKey: ["voyage-vessel-choices", eligibleOnly, q],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: "1", limit: "20" });
      if (q.trim()) params.set("q", q.trim());
      if (eligibleOnly) params.set("status", "active");
      return api<{ items: VesselSummary[] }>(`/api/v1/vessels?${params.toString()}`, token);
    },
  });
  const items = (query.data?.items ?? []).filter((vessel) =>
    eligibleOnly ? vessel.status === "active" && vessel.carrier.status === "active" : true,
  );
  return (
    <div className="choice-filter text-sm">
      <label className="flex flex-col gap-1">
        {eligibleOnly ? "Active vessel with an active carrier (required)" : "Filter by vessel"}
        <input className="border px-2 py-1" value={q} onChange={(event) => setQ(event.target.value)} />
      </label>
      {query.isLoading ? <p>Loading vessels.</p> : null}
      {query.isError ? <p>{errorMessage(query.error)}</p> : null}
      {query.isSuccess && items.length === 0 ? <p>No vessels.</p> : null}
      <div className="choice-row">
        {eligibleOnly ? null : <button type="button" onClick={() => onSelect("")}>All vessels</button>}
        {items.map((vessel) => (
          <button type="button" key={vessel.id} onClick={() => onSelect(vessel.id)} aria-pressed={selectedId === vessel.id}>
            {vessel.code} · {vessel.name} · {vessel.carrier.code} · {vessel.status === "active" ? "Active" : "Inactive"}
          </button>
        ))}
      </div>
    </div>
  );
}

function showHistoryValue(fieldName: string, value: string | null): string {
  if (!value) return "—";
  if (fieldName === "etd") return formatHistoryTime(value);
  return value;
}

function formatHistoryTime(value: string): string {
  try {
    return formatBangkokDateTime(value);
  } catch {
    return value;
  }
}

function utcToBangkokInput(value: string): string {
  return formatBangkokDateTime(value, "yyyy-MM-dd'T'HH:mm");
}

export function etdUpdateField(
  originalEtd: string | null,
  inputValue: string,
  clear: boolean,
): { etd?: string | null } {
  if (clear) {
    return { etd: null };
  }
  const displayed = originalEtd ? utcToBangkokInput(originalEtd) : "";
  if (inputValue === displayed || inputValue.length === 0) {
    return {};
  }
  return { etd: bangkokInputToUtc(inputValue) };
}

function bangkokInputToUtc(value: string): string {
  return new Date(`${value}:00+07:00`).toISOString();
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

async function api<T>(path: string, token: string | null, init?: { method?: string; body?: unknown; headers?: Record<string, string> }): Promise<T> {
  const demo = takeDemoGet<T>(path, init?.method);
  if (demo !== undefined) {
    return demo;
  }
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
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
