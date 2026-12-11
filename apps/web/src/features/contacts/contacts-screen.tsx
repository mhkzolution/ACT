"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { BackLink, PrimaryLink, ResetButton } from "@/components/ui/record-summary";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { DemoSummary } from "@/features/demo/demo-views";
import { publicApiBaseUrl } from "@/config/public-env";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type ParentType = "customer" | "shipper" | "consignee";
type Contact = {
  id: string;
  parentType: ParentType;
  parentId: string;
  contactName: string;
  position: string | null;
  department: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  notes: string | null;
  status: "active" | "inactive";
  version: number;
  reactivated?: boolean;
};

export function ContactsScreen({ mode, contactId }: { mode: "list" | "create" | "detail"; contactId?: string }) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, "manage" | "view" | "deny"> }>("/api/v1/auth/session", token),
  });
  const role = session.data?.user?.role;
  const permissions = session.data?.permissions ?? {};
  const canUpdate = permits(role, permissions, "contact.create_update", "manage");
  const canHistory = permits(role, permissions, "contact_history.view", "view");
  return (
    <main className="page-frame">
      <div className="page-heading">
        <div>
          <h1>Contacts</h1>
          <p className="page-lead">People recorded against a customer, shipper, or consignee.</p>
        </div>
        {mode !== "list" ? <BackLink href="/contacts" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/contacts/new">Create contact</PrimaryLink> : null}
      </div>
      {!token ? <p>Sign in to view contacts.</p> : null}
      {token && mode === "list" ? <ContactList token={token} /> : null}
      {token && mode === "create" && canUpdate ? <ContactForm token={token} /> : null}
      {token && mode === "detail" && contactId ? <ContactDetail id={contactId} token={token} canUpdate={canUpdate} canHistory={canHistory} /> : null}
    </main>
  );
}

const contactHelper = createDataColumns<Contact>();
const contactColumns = contactHelper.columns([
  contactHelper.accessor("contactName", {
    header: "Name",
    cell: (info) => <Link href={`/contacts/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  contactHelper.accessor("position", {
    header: "Position",
    cell: (info) => info.getValue() ?? "—",
  }),
  contactHelper.accessor("parentType", { header: "Parent" }),
  contactHelper.accessor("email", {
    header: "Email",
    cell: (info) => info.getValue() ?? "No email",
  }),
  contactHelper.accessor("status", {
    header: "Status",
    cell: (info) => <Badge variant={info.getValue() === "active" ? "success" : "neutral"}>{info.getValue()}</Badge>,
  }),
]);

function ContactList({ token }: { token: string }) {
  const [includeInactive, setIncludeInactive] = useState(false);
  const [q, setQ] = useState("");
  const query = useQuery({
    queryKey: ["contacts", q, includeInactive],
    queryFn: () => {
      const params = new URLSearchParams({ page: "1", limit: "50" });
      if (q) params.set("q", q);
      if (includeInactive) params.set("includeInactive", "true");
      return api<{ items: Contact[] }>(`/api/v1/contacts?${params.toString()}`, token);
    },
  });
  return (
    <Card>
      <CardHeader><CardTitle>Records</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3">
        <DemoSummary module="contacts" />
        <div className="table-toolbar">
          <input className="border px-2 py-1" placeholder="Search name or email" value={q} onChange={(event) => setQ(event.target.value)} />
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />Show inactive contacts</label>
          <ResetButton onClick={() => { setQ(""); setIncludeInactive(false); }} />
        </div>
        {query.isLoading ? <p>Loading contacts.</p> : null}
        {query.isError ? <p>Unable to load contacts.</p> : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No contacts.</p> : null}
        {query.data && query.data.items.length > 0 ? (
          <DataTable columns={contactColumns} data={query.data.items} minWidth="40rem" getRowId={(item) => item.id} label="Contacts" />
        ) : null}
      </CardContent>
    </Card>
  );
}

function ContactForm({ token, contact }: { token: string; contact?: Contact }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    parentType: contact?.parentType ?? "customer" as ParentType,
    parentId: contact?.parentId ?? "",
    contactName: contact?.contactName ?? "",
    position: contact?.position ?? "",
    department: contact?.department ?? "",
    phone: contact?.phone ?? "",
    mobile: contact?.mobile ?? "",
    email: contact?.email ?? "",
    notes: contact?.notes ?? "",
    reason: "",
  });
  const mutation = useMutation({
    mutationFn: () => api<Contact>(contact ? `/api/v1/contacts/${contact.id}` : "/api/v1/contacts", token, {
      method: contact ? "PATCH" : "POST",
      body: {
        ...(contact ? {} : { parentType: form.parentType, parentId: form.parentId }),
        contactName: form.contactName,
        position: form.position || null,
        department: form.department || null,
        phone: form.phone || null,
        mobile: form.mobile || null,
        email: form.email || null,
        notes: form.notes || null,
        ...(contact ? { reason: form.reason, version: contact.version } : {}),
      },
    }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["contacts"] }); },
  });
  return (
    <Card>
      <CardHeader><CardTitle>{contact ? "Edit contact" : "New contact"}</CardTitle></CardHeader>
      <CardContent>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
          {!contact ? (
            <>
              <label className="flex flex-col gap-1 text-sm">Parent
                <select className="border px-2 py-1" value={form.parentType} onChange={(event) => setForm({ ...form, parentType: event.target.value as ParentType })}>
                  <option value="customer">Customer</option>
                  <option value="shipper">Shipper</option>
                  <option value="consignee">Consignee</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">Parent id<input className="border px-2 py-1" value={form.parentId} onChange={(event) => setForm({ ...form, parentId: event.target.value })} /></label>
            </>
          ) : null}
          <label className="flex flex-col gap-1 text-sm">Name<input className="border px-2 py-1" value={form.contactName} onChange={(event) => setForm({ ...form, contactName: event.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm">Email<input className="border px-2 py-1" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm">Phone<input className="border px-2 py-1" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm">Mobile<input className="border px-2 py-1" value={form.mobile} onChange={(event) => setForm({ ...form, mobile: event.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm">Position<input className="border px-2 py-1" value={form.position} onChange={(event) => setForm({ ...form, position: event.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm">Department<input className="border px-2 py-1" value={form.department} onChange={(event) => setForm({ ...form, department: event.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">Notes<input className="border px-2 py-1" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
          {contact ? <label className="flex flex-col gap-1 text-sm sm:col-span-2">Reason<input className="border px-2 py-1" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label> : null}
          <button className="border px-3 py-2 sm:col-span-2" type="submit">{mutation.isPending ? "Saving" : "Save"}</button>
          {mutation.isError ? <p>{errorMessage(mutation.error)}</p> : null}
          {mutation.isSuccess ? <p>Saved. {mutation.data.reactivated ? "Inactive duplicate reactivated." : ""}</p> : null}
        </form>
      </CardContent>
    </Card>
  );
}

function ContactDetail({ id, token, canUpdate, canHistory }: { id: string; token: string; canUpdate: boolean; canHistory: boolean }) {
  const queryClient = useQueryClient();
  const contact = useQuery({ queryKey: ["contacts", id], queryFn: () => api<Contact>(`/api/v1/contacts/${id}`, token) });
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [confirmAgain, setConfirmAgain] = useState(false);
  const statusMutation = useMutation({
    mutationFn: (action: "inactivate" | "reactivate") => api(`/api/v1/contacts/${id}/${action}`, token, {
      method: "POST",
      body: action === "inactivate" ? { reason, version: contact.data?.version, confirm, confirmAgain } : { reason, version: contact.data?.version },
    }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["contacts", id] }); },
  });
  if (contact.isLoading) return <p>Loading contact.</p>;
  if (!contact.data) return <p>Unable to load contact.</p>;
  return (
    <div className="detail-layout">
      <Card>
        <CardHeader><CardTitle>{contact.data.contactName}</CardTitle></CardHeader>
        <CardContent className="text-sm">
          <p>{contact.data.parentType} {contact.data.parentId}</p>
          <p>{contact.data.email ?? "No email"} · {contact.data.status}</p>
        </CardContent>
      </Card>
      {canUpdate ? <ContactForm token={token} contact={contact.data} /> : null}
      {canUpdate ? (
        <Card>
          <CardContent className="flex flex-col gap-2 pt-4 text-sm">
            <p>Reference categories are not decided, so no reference count is shown.</p>
            <input className="border px-2 py-1" placeholder="Reason" value={reason} onChange={(event) => setReason(event.target.value)} />
            {contact.data.status === "active" ? (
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
      {canHistory ? <ContactHistory id={id} token={token} /> : null}
    </div>
  );
}

function ContactHistory({ id, token }: { id: string; token: string }) {
  const history = useQuery({
    queryKey: ["contacts", id, "history"],
    queryFn: () => api<{ items: Array<{ id: string; fieldName: string; previousValue: string | null; newValue: string | null; reason: string }> }>(`/api/v1/contacts/${id}/history`, token),
  });
  return (
    <Card className="detail-span">
      <CardHeader><CardTitle>History</CardTitle></CardHeader>
      <CardContent className="text-sm">
        {history.isLoading ? <p>Loading history.</p> : null}
        {history.isError ? <p>Unable to load history.</p> : null}
        {history.data?.items.length === 0 ? <p className="history-empty">No history.</p> : null}
        <ul className="flex flex-col gap-2">
          {history.data?.items.map((item) => (
            <li key={item.id}>{item.fieldName}: {item.previousValue ?? "—"} → {item.newValue ?? "—"} ({item.reason})</li>
          ))}
        </ul>
      </CardContent>
    </Card>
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
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.body ? { "Content-Type": "application/json" } : {}) },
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
