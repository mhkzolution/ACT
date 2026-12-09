"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { publicApiBaseUrl } from "@/config/public-env";
import { takeDemoGet } from "@/features/demo/read-demo-get";

type CutoffType = "cy" | "si_esi" | "vgm";

type Cutoff = {
  id: string;
  voyageId: string;
  cutoffType: CutoffType;
  cutoffAt: string;
  version: number;
};

type DeletedCutoff = {
  id: string;
  cutoffType: CutoffType;
  cutoffAt: string;
  deletedAt: string;
};

type HistoryItem = {
  id: string;
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
  reason: string;
  actorUserId: string;
  source: string;
  createdAt: string;
};

const TYPE_LABEL: Record<CutoffType, string> = {
  cy: "CY",
  si_esi: "SI/eSI",
  vgm: "VGM",
};

export function CutoffPanel({
  token,
  voyageId,
  voyageActive,
  canCreate,
  canUpdate,
  canDelete,
}: {
  token: string;
  voyageId: string;
  voyageActive: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["voyage-cutoffs", voyageId],
    retry: false,
    queryFn: async () => {
      const body = await api<{ items?: Cutoff[] }>(`/api/v1/voyages/${voyageId}/cut-offs`, token);
      return Array.isArray(body.items) ? body.items : [];
    },
  });
  const deleted = useQuery({
    queryKey: ["voyage-cutoffs-deleted", voyageId],
    retry: false,
    queryFn: async () => {
      const body = await api<{ items?: DeletedCutoff[] }>(`/api/v1/voyages/${voyageId}/cut-offs/deleted`, token);
      return Array.isArray(body.items) ? body.items : [];
    },
  });
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ["voyage-cutoffs", voyageId] });
    await client.invalidateQueries({ queryKey: ["voyage-cutoffs-deleted", voyageId] });
  };
  return (
    <Card>
      <CardHeader><CardTitle>Cut-off</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {voyageActive ? null : <p>Cut-off changes are unavailable while this voyage is inactive.</p>}
        {query.isLoading ? <p>Loading cut-off records.</p> : null}
        {query.isError ? <p role="alert">{errorMessage(query.error)} <button type="button" onClick={() => void query.refetch()}>Retry</button></p> : null}
        {query.isSuccess && query.data.length === 0 ? <p>No cut-off records.</p> : null}
        <div className="overflow-x-auto">
          <div className="flex min-w-[36rem] flex-col gap-3">
            {query.data?.map((cutoff) => (
              <CutoffRow
                key={cutoff.id}
                token={token}
                cutoff={cutoff}
                editable={voyageActive && canUpdate}
                removable={voyageActive && canDelete}
                onSaved={refresh}
              />
            ))}
          </div>
        </div>
        {voyageActive && canCreate ? <CreateCutoff token={token} voyageId={voyageId} onSaved={refresh} /> : null}
        <div className="flex flex-col gap-3 border-t pt-3">
          <p className="font-medium">Deleted cut-offs</p>
          {deleted.isLoading ? <p>Loading deleted cut-offs.</p> : null}
          {deleted.isError ? <p role="alert">{errorMessage(deleted.error)} <button type="button" onClick={() => void deleted.refetch()}>Retry</button></p> : null}
          {deleted.isSuccess && deleted.data.length === 0 ? <p>No deleted cut-offs.</p> : null}
          {deleted.data?.map((cutoff) => (
            <div key={cutoff.id} className="flex flex-col gap-2 border border-dashed p-3 text-sm">
              <p className="font-medium">Deleted · {TYPE_LABEL[cutoff.cutoffType]} · {formatBangkokDateTime(cutoff.cutoffAt)} Asia/Bangkok</p>
              <p>Deleted {formatBangkokDateTime(cutoff.deletedAt)} Asia/Bangkok. This record stays deleted.</p>
              <CutoffHistory token={token} cutoffId={cutoff.id} />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function CutoffRow({
  token,
  cutoff,
  editable,
  removable,
  onSaved,
}: {
  token: string;
  cutoff: Cutoff;
  editable: boolean;
  removable: boolean;
  onSaved: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  return (
    <div className="flex flex-col gap-2 border p-3 text-sm">
      <p className="font-medium">{TYPE_LABEL[cutoff.cutoffType]} · {formatBangkokDateTime(cutoff.cutoffAt)} Asia/Bangkok</p>
      {editable || removable ? (
        <div className="flex flex-wrap gap-3">
          {editable ? <button type="button" onClick={() => setEditing((value) => !value)}>Edit cut-off</button> : null}
          {removable ? <button type="button" className="btn-danger" onClick={() => setRemoving((value) => !value)}>Delete cut-off</button> : null}
        </div>
      ) : null}
      <CutoffHistory token={token} cutoffId={cutoff.id} />
      {editing && editable ? (
        <CutoffForm
          initialType={cutoff.cutoffType}
          initialAt={formatBangkokDateTime(cutoff.cutoffAt, "yyyy-MM-dd'T'HH:mm")}
          submitLabel="Save cut-off"
          onSubmit={(body) => api(`/api/v1/cut-offs/${cutoff.id}`, token, {
            method: "PATCH",
            body: { ...body, version: cutoff.version },
          }).then(onSaved)}
        />
      ) : null}
      {removing && removable ? <DeleteCutoff token={token} cutoff={cutoff} onSaved={onSaved} /> : null}
    </div>
  );
}

const cutoffHistoryHelper = createDataColumns<HistoryItem>();
const cutoffHistoryColumns = cutoffHistoryHelper.columns([
  cutoffHistoryHelper.accessor("fieldName", { header: "Field" }),
  cutoffHistoryHelper.accessor("previousValue", {
    header: "Previous",
    cell: (info) => info.getValue() ?? "—",
  }),
  cutoffHistoryHelper.accessor("newValue", {
    header: "New",
    cell: (info) => info.getValue() ?? "—",
  }),
  cutoffHistoryHelper.accessor("reason", { header: "Reason" }),
  cutoffHistoryHelper.accessor("actorUserId", { header: "Actor" }),
  cutoffHistoryHelper.accessor("createdAt", {
    header: "When",
    cell: (info) => `${formatBangkokDateTime(info.getValue())} Asia/Bangkok`,
  }),
  cutoffHistoryHelper.accessor("source", { header: "Source" }),
]);

function CutoffHistory({ token, cutoffId }: { token: string; cutoffId: string }) {
  const history = useQuery({
    queryKey: ["cutoff-history", cutoffId],
    retry: false,
    queryFn: () => api<{ items: HistoryItem[] }>(`/api/v1/cut-offs/${cutoffId}/history`, token),
  });
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">Cut-off history</p>
      {history.isLoading ? <p>Loading cut-off history.</p> : null}
      {history.isError ? <p role="alert">{errorMessage(history.error)} <button type="button" onClick={() => void history.refetch()}>Retry</button></p> : null}
      {history.isSuccess && history.data.items.length === 0 ? <p>No cut-off history.</p> : null}
      {history.data && history.data.items.length > 0 ? (
        <DataTable columns={cutoffHistoryColumns} data={history.data.items} minWidth="36rem" getRowId={(item) => item.id} />
      ) : null}
    </div>
  );
}

function CreateCutoff({ token, voyageId, onSaved }: { token: string; voyageId: string; onSaved: () => Promise<void> }) {
  return (
    <CutoffForm
      initialType="cy"
      initialAt=""
      submitLabel="Add cut-off"
      onSubmit={(body) => api(`/api/v1/voyages/${voyageId}/cut-offs`, token, { method: "POST", body }).then(onSaved)}
    />
  );
}

function CutoffForm({
  initialType,
  initialAt,
  submitLabel,
  onSubmit,
}: {
  initialType: CutoffType;
  initialAt: string;
  submitLabel: string;
  onSubmit: (body: { cutoffType: CutoffType; cutoffAt: string; reason: string }) => Promise<void>;
}) {
  const [cutoffType, setCutoffType] = useState<CutoffType>(initialType);
  const [cutoffAt, setCutoffAt] = useState(initialAt);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const mutation = useMutation({
    mutationFn: () => onSubmit({
      cutoffType,
      cutoffAt: new Date(`${cutoffAt}:00+07:00`).toISOString(),
      reason,
    }),
    onSuccess: () => {
      setReason("");
      setMessage("Saved.");
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); setMessage(""); mutation.mutate(); }}>
      <label className="flex flex-col gap-1 text-sm">Type
        <select className="w-full border px-2 py-1" value={cutoffType} onChange={(event) => setCutoffType(event.target.value as CutoffType)}>
          <option value="cy">CY</option>
          <option value="si_esi">SI/eSI</option>
          <option value="vgm">VGM</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">Cut-off time (Asia/Bangkok)
        <input className="w-full border px-2 py-1" type="datetime-local" value={cutoffAt} onChange={(event) => setCutoffAt(event.target.value)} required />
      </label>
      <label className="flex flex-col gap-1 text-sm">Cut-off reason (required)
        <input className="w-full border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
      </label>
      {message ? <p role="status">{message}</p> : null}
      <button type="submit" disabled={!reason.trim() || !cutoffAt || mutation.isPending}>{submitLabel}</button>
    </form>
  );
}

function DeleteCutoff({ token, cutoff, onSaved }: { token: string; cutoff: Cutoff; onSaved: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const mutation = useMutation({
    mutationFn: () => api(`/api/v1/cut-offs/${cutoff.id}/delete`, token, {
      method: "POST",
      body: { reason, version: cutoff.version },
    }),
    onSuccess: onSaved,
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
      <p>Delete this cut-off. The record stays stored for history.</p>
      <label className="flex flex-col gap-1 text-sm">Delete reason (required)
        <input className="w-full border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
      </label>
      {message ? <p role="alert">{message}</p> : null}
      <button type="submit" className="btn-danger" disabled={!reason.trim() || mutation.isPending}>Confirm delete</button>
    </form>
  );
}

async function api<T>(path: string, token: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const demo = takeDemoGet<T>(path, init?.method);
  if (demo !== undefined) {
    return demo;
  }
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? "Request failed");
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}
