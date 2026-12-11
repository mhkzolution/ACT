"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { BackLink, PrimaryLink, ResetButton } from "@/components/ui/record-summary";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { publicApiBaseUrl } from "@/config/public-env";
import { DemoSummary } from "@/features/demo/demo-views";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type Kind = "customer" | "shipper" | "consignee";
type PermissionEffect = "manage" | "view" | "deny";

type Party = {
  id: string;
  code: string;
  companyName: string;
  taxId: string | null;
  afdsCustomerCode: string | null;
  address: string;
  subDistrict: string;
  district: string;
  province: string;
  postalCode: string;
  country: string;
  phone: string | null;
  email: string | null;
  status: "active" | "inactive";
  version: number;
  duplicateWarnings?: string[];
};

const COPY: Record<Kind, { title: string; path: string; prefix: string; lead: string; summary: string }> = {
  customer: { title: "Customers", path: "customers", prefix: "CUS-", lead: "Companies that place freight bookings.", summary: "customers" },
  shipper: { title: "Shippers", path: "shippers", prefix: "SHP-", lead: "Companies that hand the cargo to the carrier.", summary: "shippers" },
  consignee: { title: "Consignees", path: "consignees", prefix: "CNE-", lead: "Companies that receive the cargo.", summary: "consignees" },
};

export function PartiesScreen({ kind, mode, partyId }: { kind: Kind; mode: "list" | "create" | "detail"; partyId?: string }) {
  const token = useBrowserToken();
  const copy = COPY[kind];
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const permissions = session.data?.permissions ?? {};
  const role = session.data?.user?.role;
  const canUpdate = permits(role, permissions, `${kind}.create_update`, "manage");
  const canCode = permits(role, permissions, `${kind}.code_update`, "manage");
  const canHistory = permits(role, permissions, `${kind}_history.view`, "view");

  return (
    <main className="page-frame">
      <div className="page-heading">
        <div>
          <h1>{copy.title}</h1>
          <p className="page-lead">{copy.lead}</p>
        </div>
        {mode !== "list" ? <BackLink href={`/${copy.path}`} /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href={`/${copy.path}/new`}>Create {kind}</PrimaryLink> : null}
      </div>
      {!token ? <p>Sign in to view {copy.title.toLowerCase()}.</p> : null}
      {token && mode === "list" ? <PartyList kind={kind} token={token} /> : null}
      {token && mode === "create" && canUpdate ? <PartyForm kind={kind} token={token} /> : null}
      {token && mode === "detail" && partyId ? (
        <PartyDetail kind={kind} id={partyId} token={token} canUpdate={canUpdate} canCode={canCode} canHistory={canHistory} />
      ) : null}
    </main>
  );
}

const partyColumnCache = new Map<string, ReturnType<ReturnType<typeof createDataColumns<Party>>["columns"]>>();

function partyColumns(path: string) {
  const cached = partyColumnCache.get(path);
  if (cached) {
    return cached;
  }
  const helper = createDataColumns<Party>();
  const columns = helper.columns([
    helper.accessor("code", {
      header: "Code",
      cell: (info) => <Link href={`/${path}/${info.row.original.id}`}>{info.getValue()}</Link>,
    }),
    helper.accessor("companyName", { header: "Company" }),
    helper.accessor("country", { header: "Country" }),
    helper.accessor("status", {
      header: "Status",
      cell: (info) => (
        <Badge variant={info.getValue() === "active" ? "success" : "neutral"}>{info.getValue()}</Badge>
      ),
    }),
  ]);
  partyColumnCache.set(path, columns);
  return columns;
}

function PartyList({ kind, token }: { kind: Kind; token: string }) {
  const copy = COPY[kind];
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [kind, q, status, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      return api<{ items: Party[]; total: number }>(`/api/v1/${copy.path}?${params.toString()}`, token);
    },
  });
  return (
    <Card>
      <CardHeader><CardTitle>Records</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3">
        <DemoSummary module={copy.summary} />
        <div className="table-toolbar">
          <input className="border px-2 py-1" placeholder="Search code or company" value={q} onChange={(event) => { setPage(1); setQ(event.target.value); }} />
          <select className="border px-2 py-1" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <ResetButton onClick={() => { setPage(1); setQ(""); setStatus(""); }} />
        </div>
        {query.isLoading ? <p>Loading {copy.title.toLowerCase()}.</p> : null}
        {query.isError ? <p>Unable to load {copy.title.toLowerCase()}.</p> : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No {copy.title.toLowerCase()}.</p> : null}
        {query.isSuccess && query.data.items.length > 0 ? (
          <DataTable
            columns={partyColumns(copy.path)}
            data={query.data.items}
            getRowId={(item) => item.id}
          />
        ) : null}
        <div className="flex gap-2">
          <button type="button" className="border px-2 py-1" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <button type="button" className="border px-2 py-1" disabled={!query.data || page * 20 >= query.data.total} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </CardContent>
    </Card>
  );
}

function PartyForm({ kind, token, party }: { kind: Kind; token: string; party?: Party }) {
  const copy = COPY[kind];
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    companyName: party?.companyName ?? "",
    taxId: party?.taxId ?? "",
    afdsCustomerCode: party?.afdsCustomerCode ?? "",
    address: party?.address ?? "",
    subDistrict: party?.subDistrict ?? "",
    district: party?.district ?? "",
    province: party?.province ?? "",
    postalCode: party?.postalCode ?? "",
    country: party?.country ?? "",
    phone: party?.phone ?? "",
    email: party?.email ?? "",
    reason: "",
    acknowledgeNameMatch: false,
    acknowledgeTaxReview: false,
  });
  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        companyName: form.companyName,
        taxId: form.taxId || null,
        address: form.address,
        subDistrict: form.subDistrict,
        district: form.district,
        province: form.province,
        postalCode: form.postalCode,
        country: form.country,
        phone: form.phone || null,
        email: form.email || null,
        ...(kind === "customer" ? {
          afdsCustomerCode: form.afdsCustomerCode || null,
          acknowledgeNameMatch: form.acknowledgeNameMatch,
          acknowledgeTaxReview: form.acknowledgeTaxReview,
        } : {}),
        ...(party ? { reason: form.reason, version: party.version } : {}),
      };
      return api<Party>(party ? `/api/v1/${copy.path}/${party.id}` : `/api/v1/${copy.path}`, token, {
        method: party ? "PATCH" : "POST",
        body,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [kind] });
    },
  });
  return (
    <Card>
      <CardHeader><CardTitle>{party ? "Edit record" : `New ${kind}`}</CardTitle></CardHeader>
      <CardContent>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
          <Field label="Company name" value={form.companyName} onChange={(value) => setForm({ ...form, companyName: value })} />
          <Field label="Tax ID" value={form.taxId} onChange={(value) => setForm({ ...form, taxId: value })} />
          {kind === "customer" ? <Field label="AFDS customer code" value={form.afdsCustomerCode} onChange={(value) => setForm({ ...form, afdsCustomerCode: value })} /> : null}
          <Field label="Address" value={form.address} onChange={(value) => setForm({ ...form, address: value })} />
          <Field label="Sub-district" value={form.subDistrict} onChange={(value) => setForm({ ...form, subDistrict: value })} />
          <Field label="District" value={form.district} onChange={(value) => setForm({ ...form, district: value })} />
          <Field label="Province" value={form.province} onChange={(value) => setForm({ ...form, province: value })} />
          <Field label="Postal code" value={form.postalCode} onChange={(value) => setForm({ ...form, postalCode: value })} />
          <Field label="Country" value={form.country} onChange={(value) => setForm({ ...form, country: value })} />
          <Field label="Phone" value={form.phone} onChange={(value) => setForm({ ...form, phone: value })} />
          <Field label="Email" value={form.email} onChange={(value) => setForm({ ...form, email: value })} />
          {party ? <Field label="Reason" value={form.reason} onChange={(value) => setForm({ ...form, reason: value })} /> : null}
          {kind === "customer" ? (
            <div className="flex flex-col gap-2 sm:col-span-2">
              <label className="flex gap-2 text-sm"><input type="checkbox" checked={form.acknowledgeNameMatch} onChange={(event) => setForm({ ...form, acknowledgeNameMatch: event.target.checked })} />Continue after a company-name warning</label>
              <label className="flex gap-2 text-sm"><input type="checkbox" checked={form.acknowledgeTaxReview} onChange={(event) => setForm({ ...form, acknowledgeTaxReview: event.target.checked })} />Continue after Tax ID review</label>
            </div>
          ) : null}
          <button className="border px-3 py-2 sm:col-span-2" type="submit">{mutation.isPending ? "Saving" : "Save"}</button>
          {mutation.isError ? <p className="sm:col-span-2">{errorMessage(mutation.error)}</p> : null}
          {mutation.isSuccess ? <p className="sm:col-span-2">Saved {mutation.data.code}. {mutation.data.duplicateWarnings?.join(" ") ?? ""}</p> : null}
        </form>
      </CardContent>
    </Card>
  );
}

function PartyDetail({ kind, id, token, canUpdate, canCode, canHistory }: { kind: Kind; id: string; token: string; canUpdate: boolean; canCode: boolean; canHistory: boolean }) {
  const copy = COPY[kind];
  const queryClient = useQueryClient();
  const party = useQuery({ queryKey: [kind, id], queryFn: () => api<Party>(`/api/v1/${copy.path}/${id}`, token) });
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [confirmAgain, setConfirmAgain] = useState(false);
  const codeMutation = useMutation({
    mutationFn: () => api(`/api/v1/${copy.path}/${id}/code`, token, { method: "POST", body: { code, reason, version: party.data?.version } }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: [kind, id] }); },
  });
  const statusMutation = useMutation({
    mutationFn: (action: "inactivate" | "reactivate") => api(`/api/v1/${copy.path}/${id}/${action}`, token, {
      method: "POST",
      body: action === "inactivate"
        ? { reason, version: party.data?.version, confirm, confirmAgain }
        : { reason, version: party.data?.version },
    }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: [kind, id] }); },
  });
  if (party.isLoading) return <p>Loading record.</p>;
  if (party.isError || !party.data) return <p>Unable to load record.</p>;
  return (
    <div className="detail-layout">
      <Card>
        <CardHeader><CardTitle>{party.data.code} · {party.data.companyName}</CardTitle></CardHeader>
        <CardContent className="grid gap-1 text-sm sm:grid-cols-2">
          <p>Tax ID: {party.data.taxId ?? "—"}</p>
          <p>Status: {party.data.status}</p>
          <p>Address: {party.data.address}</p>
          <p>{party.data.subDistrict}, {party.data.district}, {party.data.province} {party.data.postalCode}</p>
          <p>Country: {party.data.country}</p>
          {kind === "customer" ? <p>AFDS customer code: {party.data.afdsCustomerCode ?? "—"}</p> : null}
        </CardContent>
      </Card>
      {canUpdate ? <PartyForm kind={kind} token={token} party={party.data} /> : null}
      {canCode ? (
        <Card>
          <CardHeader><CardTitle>Edit code</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Field label={`${copy.prefix} code`} value={code} onChange={setCode} />
            <Field label="Reason" value={reason} onChange={setReason} />
            <button type="button" className="border px-3 py-2" onClick={() => codeMutation.mutate()}>Save code</button>
            {codeMutation.isError ? <p>{errorMessage(codeMutation.error)}</p> : null}
          </CardContent>
        </Card>
      ) : null}
      {canUpdate ? (
        <Card>
          <CardHeader><CardTitle>{party.data.status === "active" ? "Inactivate" : "Reactivate"}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>Reference categories are not decided, so no reference count is shown. Existing references stay. An inactive record cannot be selected for a new relationship.</p>
            <Field label="Reason" value={reason} onChange={setReason} />
            {party.data.status === "active" ? (
              <>
                <label className="flex gap-2"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} />First confirmation</label>
                <label className="flex gap-2"><input type="checkbox" checked={confirmAgain} onChange={(event) => setConfirmAgain(event.target.checked)} />Second confirmation</label>
                <button type="button" className="border px-3 py-2" onClick={() => statusMutation.mutate("inactivate")}>Inactivate</button>
              </>
            ) : <button type="button" className="border px-3 py-2" onClick={() => statusMutation.mutate("reactivate")}>Reactivate</button>}
            {statusMutation.isError ? <p>{errorMessage(statusMutation.error)}</p> : null}
          </CardContent>
        </Card>
      ) : null}
      {canHistory ? <History path={`${copy.path}/${id}`} token={token} /> : null}
    </div>
  );
}

function History({ path, token }: { path: string; token: string }) {
  const history = useQuery({
    queryKey: ["history", path],
    queryFn: () => api<{ items: Array<{ id: string; fieldName: string; previousValue: string | null; newValue: string | null; reason: string }> }>(`/api/v1/${path}/history`, token),
  });
  return (
    <Card className="detail-span">
      <CardHeader><CardTitle>History</CardTitle></CardHeader>
      <CardContent>
        {history.isLoading ? <p>Loading history.</p> : null}
        {history.isError ? <p>Unable to load history.</p> : null}
        {history.data?.items.length === 0 ? <p className="history-empty">No history.</p> : null}
        <ul className="flex flex-col gap-2 text-sm">
          {history.data?.items.map((item) => (
            <li key={item.id}>{item.fieldName}: {item.previousValue ?? "—"} → {item.newValue ?? "—"} ({item.reason})</li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{label}</span>
      <input className="border px-2 py-1" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function useBrowserToken(): string | null {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    try { setToken(readSession()?.accessToken ?? null); } catch { setToken(null); }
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
