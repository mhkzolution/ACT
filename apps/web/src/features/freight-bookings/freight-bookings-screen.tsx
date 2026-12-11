"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { BackLink, PrimaryLink, RefreshButton, ResetButton } from "@/components/ui/record-summary";
import { publicApiBaseUrl } from "@/config/public-env";
import { DemoBookingCutoffs, DemoSummary } from "@/features/demo/demo-views";
import { isDemoDatasetEnabled } from "@/features/demo/demo-mode";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type PermissionEffect = "manage" | "view" | "deny";
type BookingStatus = "draft" | "cancelled";
type TaskStatus = "pending" | "completed" | "cancelled";
type TaskType = "si" | "vgm" | "bl";

type Booking = {
  id: string;
  bookingNumber: string | null;
  status: BookingStatus;
  version: number;
  customerId: string;
  customerCode: string;
  customerCompanyName: string;
  voyageId: string;
  voyageNumber: string;
  vesselName?: string | null;
  etd?: string | null;
  shipperId: string | null;
  shipperCode: string | null;
  shipperCompanyName: string | null;
  consigneeId: string | null;
  consigneeCode: string | null;
  consigneeCompanyName: string | null;
  customerContactId: string | null;
  customerContactName: string | null;
  customerContactEmail: string | null;
  customerContactPhone: string | null;
  shipperContactId: string | null;
  shipperContactName: string | null;
  shipperContactEmail: string | null;
  shipperContactPhone: string | null;
  consigneeContactId: string | null;
  consigneeContactName: string | null;
  consigneeContactEmail: string | null;
  consigneeContactPhone: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt?: string;
};

type Task = {
  id: string;
  taskType: TaskType;
  status: TaskStatus;
  version: number;
  completedOn: string | null;
  documentNumber: string | null;
  remarks: string | null;
};

type Named = { id: string; code?: string; companyName?: string; voyageNumber?: string; contactName?: string };
type ScreenMode = "list" | "create" | "detail";

const TASK_LABEL: Record<TaskType, string> = { si: "SI", vgm: "VGM", bl: "B/L" };

export function FreightBookingsScreen({ mode, bookingId }: { mode: ScreenMode; bookingId?: string }) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { id: string; role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const permissions = session.data?.permissions ?? {};
  const role = session.data?.user?.role;
  const canUpdate = permits(role, permissions, "booking.update", "manage");
  const canManageTasks = permits(role, permissions, "doc_task.manage", "manage");

  if (!token) {
    return (
      <main className="page-frame flex flex-col">
        <Card>
          <CardHeader><CardTitle>Freight Booking</CardTitle></CardHeader>
          <CardContent><p>Sign in required.</p></CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="page-frame flex flex-col">
      <div className="page-heading">
        <div>
          <h1>Freight Booking</h1>
          <p className="page-lead">Draft and cancelled bookings, with the customer, voyage, and DOC tasks on each record.</p>
        </div>
        {mode !== "list" ? <BackLink href="/freight-bookings" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/freight-bookings/new">Create draft</PrimaryLink> : null}
      </div>
      {mode === "list" ? <BookingList token={token} /> : null}
      {mode === "create" && session.isSuccess && canUpdate ? <BookingForm token={token} /> : null}
      {mode === "create" && session.isSuccess && !canUpdate ? <p>You cannot create a freight booking.</p> : null}
      {mode === "detail" && bookingId ? (
        <BookingDetail token={token} id={bookingId} canUpdate={canUpdate} canManageTasks={canManageTasks} />
      ) : null}
    </main>
  );
}

type BookingHistoryItem = {
  id: string;
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
  reason: string;
  actorUserId: string;
  createdAt: string;
};

const bookingHelper = createDataColumns<Booking>();
const bookingColumnDefs = [
  bookingHelper.accessor("bookingNumber", {
    header: "Our booking no.",
    cell: (info) => (
      <Link href={`/freight-bookings/${info.row.original.id}`}>{info.getValue() ?? "Draft"}</Link>
    ),
  }),
  bookingHelper.display({
    id: "customer",
    header: "Customer",
    cell: (info) => label(info.row.original.customerCode, info.row.original.customerCompanyName),
  }),
  bookingHelper.display({
    id: "shipper",
    header: "Shipper",
    cell: (info) => info.row.original.shipperCompanyName ? label(info.row.original.shipperCode, info.row.original.shipperCompanyName) : "—",
  }),
  bookingHelper.display({
    id: "consignee",
    header: "Consignee",
    cell: (info) => info.row.original.consigneeCompanyName ? label(info.row.original.consigneeCode, info.row.original.consigneeCompanyName) : "—",
  }),
  bookingHelper.accessor("voyageNumber", { header: "Voyage" }),
  bookingHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
];
const bookingColumns = bookingHelper.columns(bookingColumnDefs);
const demoBookingColumns = bookingHelper.columns([
  ...bookingColumnDefs,
  bookingHelper.accessor("vesselName", {
    header: "Vessel",
    cell: (info) => info.getValue() ?? "—",
  }),
  bookingHelper.accessor("etd", {
    header: "ETD",
    cell: (info) => {
      const etd = info.getValue();
      return etd ? formatBangkokDateTime(etd) : "—";
    },
  }),
  bookingHelper.accessor("updatedAt", {
    header: "Updated",
    cell: (info) => {
      const updatedAt = info.getValue();
      return updatedAt ? formatBangkokDateTime(updatedAt) : "—";
    },
  }),
]);

const bookingHistoryHelper = createDataColumns<BookingHistoryItem>();
const bookingHistoryColumns = bookingHistoryHelper.columns([
  bookingHistoryHelper.accessor("fieldName", { header: "Field" }),
  bookingHistoryHelper.display({
    id: "previous",
    header: "Previous",
    cell: (info) => historyValue(info.row.original.fieldName, info.row.original.previousValue),
  }),
  bookingHistoryHelper.display({
    id: "new",
    header: "New",
    cell: (info) => historyValue(info.row.original.fieldName, info.row.original.newValue),
  }),
  bookingHistoryHelper.accessor("reason", { header: "Reason" }),
  bookingHistoryHelper.accessor("actorUserId", { header: "Actor" }),
  bookingHistoryHelper.accessor("createdAt", {
    header: "When",
    cell: (info) => formatBangkokDateTime(info.getValue()),
  }),
]);

function BookingList({ token }: { token: string }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["freight-bookings", q, status, page],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      return api<{ items: Booking[]; page: number; total: number }>(`/api/v1/freight-bookings?${params.toString()}`, token);
    },
  });
  const items = query.data?.items ?? [];
  const pages = Math.max(1, Math.ceil((query.data?.total ?? 0) / 20));
  return (
    <Card>
      <CardHeader><CardTitle>Booking list</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DemoSummary module="freight" />
        <div className="table-toolbar">
          <label className="flex flex-1 flex-col gap-1 text-sm">
            Search booking number, customer code, or customer name
            <input className="w-full border px-2 py-1" value={q} onChange={(event) => { setPage(1); setQ(event.target.value); }} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Status
            <select className="border px-2 py-1" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
              <option value="">All</option>
              <option value="draft">Draft</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
          <RefreshButton onClick={() => void query.refetch()} pending={query.isFetching} />
          <ResetButton onClick={() => { setPage(1); setQ(""); setStatus(""); }} />
        </div>
        {query.isLoading ? <p>Loading freight bookings.</p> : null}
        {query.isError ? <ErrorText error={query.error} onRetry={() => void query.refetch()} /> : null}
        {query.isSuccess && items.length === 0 ? <p>No freight bookings.</p> : null}
        <DataTable columns={isDemoDatasetEnabled() ? demoBookingColumns : bookingColumns} data={items} minWidth="52rem" getRowId={(item) => item.id} label="Freight bookings" />
        <div className="pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      </CardContent>
    </Card>
  );
}

function BookingForm({ token }: { token: string }) {
  const [customerId, setCustomerId] = useState("");
  const [voyageId, setVoyageId] = useState("");
  const [shipperId, setShipperId] = useState("");
  const [consigneeId, setConsigneeId] = useState("");
  const [customerContactId, setCustomerContactId] = useState("");
  const [shipperContactId, setShipperContactId] = useState("");
  const [consigneeContactId, setConsigneeContactId] = useState("");
  const [bookingNumber, setBookingNumber] = useState("");
  const [containerNumbers, setContainerNumbers] = useState<string[]>([""]);
  const [message, setMessage] = useState("");
  const customers = useOptions(token, "/api/v1/customers?page=1&limit=100");
  const shippers = useOptions(token, "/api/v1/shippers?page=1&limit=100");
  const consignees = useOptions(token, "/api/v1/consignees?page=1&limit=100");
  const voyages = useOptions(token, "/api/v1/voyages?page=1&limit=100");
  const customerContacts = useOptions(token, customerId ? `/api/v1/contacts?parentType=customer&parentId=${customerId}&page=1&limit=100` : "");
  const shipperContacts = useOptions(token, shipperId ? `/api/v1/contacts?parentType=shipper&parentId=${shipperId}&page=1&limit=100` : "");
  const consigneeContacts = useOptions(token, consigneeId ? `/api/v1/contacts?parentType=consignee&parentId=${consigneeId}&page=1&limit=100` : "");
  const mutation = useMutation({
    mutationFn: () => api<Booking>("/api/v1/freight-bookings", token, {
      method: "POST",
      body: {
        customerId,
        voyageId,
        bookingNumber: bookingNumber.trim() || null,
        shipperId: shipperId || null,
        consigneeId: consigneeId || null,
        customerContactId: customerContactId || null,
        shipperContactId: shipperContactId || null,
        consigneeContactId: consigneeContactId || null,
        containers: containerNumbers.map((containerNumber) => ({ containerNumber })),
      },
    }),
    onSuccess: (booking) => {
      window.location.assign(`/freight-bookings/${booking.id}`);
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader><CardTitle>Create draft</CardTitle></CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); setMessage(""); mutation.mutate(); }}>
          <Choice label="Customer" required value={customerId} options={customers.data ?? []} onChange={(value) => { setCustomerId(value); setCustomerContactId(""); }} />
          <Choice label="Voyage" required value={voyageId} options={voyages.data ?? []} onChange={setVoyageId} />
          <Choice label="Shipper" value={shipperId} options={shippers.data ?? []} onChange={(value) => { setShipperId(value); setShipperContactId(""); }} />
          <Choice label="Consignee" value={consigneeId} options={consignees.data ?? []} onChange={(value) => { setConsigneeId(value); setConsigneeContactId(""); }} />
          <Choice label="Customer contact" value={customerContactId} options={customerContacts.data ?? []} onChange={setCustomerContactId} />
          <Choice label="Shipper contact" value={shipperContactId} options={shipperContacts.data ?? []} onChange={setShipperContactId} />
          <Choice label="Consignee contact" value={consigneeContactId} options={consigneeContacts.data ?? []} onChange={setConsigneeContactId} />
          <label className="flex flex-col gap-1 text-sm">
            Booking number (optional)
            <input className="w-full border px-2 py-1" value={bookingNumber} onChange={(event) => setBookingNumber(event.target.value)} />
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm">Container numbers</legend>
            {containerNumbers.map((containerNumber, index) => (
              <div key={index} className="flex items-center gap-2">
                <label className="flex flex-1 flex-col gap-1 text-sm">
                  Container number
                  <input
                    className="w-full border px-2 py-1"
                    value={containerNumber}
                    aria-invalid={containerNumber.replaceAll(" ", "").length === 0}
                    onChange={(event) => {
                      const next = [...containerNumbers];
                      next[index] = event.target.value;
                      setContainerNumbers(next);
                    }}
                  />
                </label>
                {containerNumbers.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setContainerNumbers(containerNumbers.filter((_, item) => item !== index))}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ))}
            <button type="button" onClick={() => setContainerNumbers([...containerNumbers, ""])}>Add container</button>
            {containerNumbers.some((containerNumber) => containerNumber.replaceAll(" ", "").length === 0) ? (
              <p role="alert">Enter a container number.</p>
            ) : null}
          </fieldset>
          {message ? <p role="alert">{message}</p> : null}
          <button
            type="submit"
            disabled={mutation.isPending || !customerId || !voyageId || containerNumbers.some((containerNumber) => containerNumber.replaceAll(" ", "").length === 0)}
          >
            Save draft
          </button>
        </form>
      </CardContent>
    </Card>
  );
}

function BookingDetail({ token, id, canUpdate, canManageTasks }: { token: string; id: string; canUpdate: boolean; canManageTasks: boolean }) {
  const client = useQueryClient();
  const booking = useQuery({
    queryKey: ["freight-booking", id],
    retry: false,
    queryFn: () => api<Booking>(`/api/v1/freight-bookings/${id}`, token),
  });
  const history = useQuery({
    queryKey: ["freight-booking-history", id],
    enabled: booking.isSuccess,
    retry: false,
    queryFn: () => api<{ items: Array<{ id: string; fieldName: string; previousValue: string | null; newValue: string | null; reason: string; actorUserId: string; createdAt: string }> }>(`/api/v1/freight-bookings/${id}/history`, token),
  });
  const tasks = useQuery({
    queryKey: ["freight-booking-tasks", id],
    enabled: booking.isSuccess && canManageTasks,
    retry: false,
    queryFn: () => api<{ items: Task[] }>(`/api/v1/freight-bookings/${id}/tasks`, token),
  });
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const cancel = useMutation({
    mutationFn: () => api<Booking>(`/api/v1/freight-bookings/${id}/cancel`, token, {
      method: "POST",
      body: { reason, version: booking.data?.version },
    }),
    onSuccess: async () => {
      setCancelling(false);
      setReason("");
      setMessage("Booking cancelled. Spare Space was not changed.");
      await client.invalidateQueries({ queryKey: ["freight-booking", id] });
      await client.invalidateQueries({ queryKey: ["freight-booking-history", id] });
      await client.invalidateQueries({ queryKey: ["freight-booking-tasks", id] });
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  if (booking.isLoading) return <p>Loading freight booking.</p>;
  if (booking.isError) return <ErrorText error={booking.error} onRetry={() => void booking.refetch()} />;
  const record = booking.data;
  if (!record) return null;
  const draft = record.status === "draft";
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader><CardTitle>{record.bookingNumber ?? "Draft"}</CardTitle></CardHeader>
        <CardContent className="section-grid text-sm">
          <section className="detail-section">
            <h2>Booking information</h2>
            <p>Status <StatusBadge status={record.status} /></p>
            {record.updatedAt ? <p>Updated {formatBangkokDateTime(record.updatedAt)}</p> : null}
          </section>
          <section className="detail-section">
            <h2>Customer information</h2>
            <p>Customer <Link href={`/customers/${record.customerId}`}>{label(record.customerCode, record.customerCompanyName)}</Link></p>
            <Snapshot title="Customer contact" name={record.customerContactName} email={record.customerContactEmail} phone={record.customerContactPhone} />
          </section>
          <section className="detail-section">
            <h2>Shipper information</h2>
            <p>Shipper {record.shipperId ? <Link href={`/shippers/${record.shipperId}`}>{label(record.shipperCode, record.shipperCompanyName)}</Link> : "None"}</p>
            <Snapshot title="Shipper contact" name={record.shipperContactName} email={record.shipperContactEmail} phone={record.shipperContactPhone} />
          </section>
          <section className="detail-section">
            <h2>Consignee information</h2>
            <p>Consignee {record.consigneeId ? <Link href={`/consignees/${record.consigneeId}`}>{label(record.consigneeCode, record.consigneeCompanyName)}</Link> : "None"}</p>
            <Snapshot title="Consignee contact" name={record.consigneeContactName} email={record.consigneeContactEmail} phone={record.consigneeContactPhone} />
          </section>
          <section className="detail-section">
            <h2>Vessel / voyage</h2>
            <p>Voyage <Link href={`/voyages/${record.voyageId}`}>{record.voyageNumber}</Link></p>
            {record.vesselName ? <p>Vessel {record.vesselName}</p> : null}
            {record.etd ? <p>ETD {formatBangkokDateTime(record.etd)}</p> : null}
          </section>
          <DemoBookingCutoffs voyageId={record.voyageId} />
          {record.status === "cancelled" ? <p>Cancelled {record.cancelledAt ? formatBangkokDateTime(record.cancelledAt) : ""} because {record.cancelReason}</p> : null}
          {draft && canUpdate ? (
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => setEditing((value) => !value)}>Edit draft</button>
              <button type="button" className="btn-cancel" onClick={() => setCancelling((value) => !value)}>Cancel booking</button>
            </div>
          ) : null}
          {cancelling && draft && canUpdate ? (
            <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); if (reason.trim()) cancel.mutate(); }}>
              <p>Confirm cancellation. This does not release Spare Space.</p>
              <label className="flex flex-col gap-1">
                Cancellation reason (required)
                <input className="w-full border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
              </label>
              <button type="submit" className="btn-cancel" disabled={!reason.trim() || cancel.isPending}>Confirm cancellation</button>
            </form>
          ) : null}
          {message ? <p role="status">{message}</p> : null}
        </CardContent>
      </Card>
      {editing && draft && canUpdate ? (
        <EditDraft token={token} booking={record} onSaved={async () => {
          setEditing(false);
          await client.invalidateQueries({ queryKey: ["freight-booking", id] });
          await client.invalidateQueries({ queryKey: ["freight-booking-history", id] });
        }} />
      ) : null}
      <Card>
        <CardHeader><CardTitle>DOC tasks</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!canManageTasks ? <p>DOC task controls are hidden for this session.</p> : null}
          {tasks.isLoading ? <p>Loading DOC tasks.</p> : null}
          {tasks.isError ? <ErrorText error={tasks.error} onRetry={() => void tasks.refetch()} /> : null}
          {tasks.data?.items.map((task) => (
            <TaskCard key={task.id} token={token} task={task} editable={canManageTasks && draft} onSaved={async () => {
              await client.invalidateQueries({ queryKey: ["freight-booking-tasks", id] });
            }} />
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Booking history</CardTitle></CardHeader>
        <CardContent>
          {history.isLoading ? <p>Loading booking history.</p> : null}
          {history.isError ? <ErrorText error={history.error} onRetry={() => void history.refetch()} /> : null}
          {history.isSuccess && history.data.items.length === 0 ? <p>No booking history.</p> : null}
          <DataTable columns={bookingHistoryColumns} data={history.data?.items} minWidth="36rem" getRowId={(item) => item.id} />
        </CardContent>
      </Card>
    </div>
  );
}

function EditDraft({ token, booking, onSaved }: { token: string; booking: Booking; onSaved: () => Promise<void> }) {
  const [customerId, setCustomerId] = useState(booking.customerId);
  const [voyageId, setVoyageId] = useState(booking.voyageId);
  const [shipperId, setShipperId] = useState(booking.shipperId ?? "");
  const [consigneeId, setConsigneeId] = useState(booking.consigneeId ?? "");
  const [customerContactId, setCustomerContactId] = useState(booking.customerContactId ?? "");
  const [shipperContactId, setShipperContactId] = useState(booking.shipperContactId ?? "");
  const [consigneeContactId, setConsigneeContactId] = useState(booking.consigneeContactId ?? "");
  const [bookingNumber, setBookingNumber] = useState(booking.bookingNumber ?? "");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const customers = useOptions(token, "/api/v1/customers?page=1&limit=100");
  const shippers = useOptions(token, "/api/v1/shippers?page=1&limit=100");
  const consignees = useOptions(token, "/api/v1/consignees?page=1&limit=100");
  const voyages = useOptions(token, "/api/v1/voyages?page=1&limit=100");
  const customerContacts = useOptions(token, customerId ? `/api/v1/contacts?parentType=customer&parentId=${customerId}&page=1&limit=100` : "");
  const shipperContacts = useOptions(token, shipperId ? `/api/v1/contacts?parentType=shipper&parentId=${shipperId}&page=1&limit=100` : "");
  const consigneeContacts = useOptions(token, consigneeId ? `/api/v1/contacts?parentType=consignee&parentId=${consigneeId}&page=1&limit=100` : "");
  const mutation = useMutation({
    mutationFn: () => api<Booking>(`/api/v1/freight-bookings/${booking.id}`, token, {
      method: "PATCH",
      body: {
        version: booking.version,
        reason,
        customerId,
        voyageId,
        bookingNumber: bookingNumber.trim() || null,
        shipperId: shipperId || null,
        consigneeId: consigneeId || null,
        customerContactId: customerContactId || null,
        shipperContactId: shipperContactId || null,
        consigneeContactId: consigneeContactId || null,
      },
    }),
    onSuccess: () => void onSaved(),
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <Card>
      <CardHeader><CardTitle>Edit draft</CardTitle></CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
          <Choice label="Customer" required value={customerId} options={customers.data ?? []} current={customerId === booking.customerId ? { id: booking.customerId, code: booking.customerCode, companyName: booking.customerCompanyName } : undefined} onChange={(value) => { setCustomerId(value); setCustomerContactId(""); }} />
          <Choice label="Voyage" required value={voyageId} options={voyages.data ?? []} current={voyageId === booking.voyageId ? { id: booking.voyageId, voyageNumber: booking.voyageNumber } : undefined} onChange={setVoyageId} />
          <Choice label="Shipper" value={shipperId} options={shippers.data ?? []} current={shipperId && shipperId === booking.shipperId ? { id: booking.shipperId, code: booking.shipperCode ?? undefined, companyName: booking.shipperCompanyName ?? undefined } : undefined} onChange={(value) => { setShipperId(value); setShipperContactId(""); }} />
          <Choice label="Consignee" value={consigneeId} options={consignees.data ?? []} current={consigneeId && consigneeId === booking.consigneeId ? { id: booking.consigneeId, code: booking.consigneeCode ?? undefined, companyName: booking.consigneeCompanyName ?? undefined } : undefined} onChange={(value) => { setConsigneeId(value); setConsigneeContactId(""); }} />
          <Choice label="Customer contact" value={customerContactId} options={customerContacts.data ?? []} current={customerContactId && customerContactId === booking.customerContactId ? { id: booking.customerContactId, contactName: booking.customerContactName ?? undefined } : undefined} onChange={setCustomerContactId} />
          <Choice label="Shipper contact" value={shipperContactId} options={shipperContacts.data ?? []} current={shipperContactId && shipperContactId === booking.shipperContactId ? { id: booking.shipperContactId, contactName: booking.shipperContactName ?? undefined } : undefined} onChange={setShipperContactId} />
          <Choice label="Consignee contact" value={consigneeContactId} options={consigneeContacts.data ?? []} current={consigneeContactId && consigneeContactId === booking.consigneeContactId ? { id: booking.consigneeContactId, contactName: booking.consigneeContactName ?? undefined } : undefined} onChange={setConsigneeContactId} />
          <label className="flex flex-col gap-1 text-sm">
            Booking number (optional)
            <input className="w-full border px-2 py-1" value={bookingNumber} onChange={(event) => setBookingNumber(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Reason (required)
            <input className="w-full border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
          </label>
          {message ? <p role="alert">{message}</p> : null}
          <button type="submit" disabled={!reason.trim() || !customerId || !voyageId || mutation.isPending}>Save changes</button>
        </form>
      </CardContent>
    </Card>
  );
}

function TaskCard({ token, task, editable, onSaved }: { token: string; task: Task; editable: boolean; onSaved: () => Promise<void> }) {
  const [status, setStatus] = useState<"pending" | "completed">(task.status === "completed" ? "completed" : "pending");
  const [completedOn, setCompletedOn] = useState(task.completedOn ?? "");
  const [documentNumber, setDocumentNumber] = useState(task.documentNumber ?? "");
  const [remarks, setRemarks] = useState(task.remarks ?? "");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const mutation = useMutation({
    mutationFn: () => api(`/api/v1/doc-tasks/${task.id}`, token, {
      method: "PATCH",
      body: {
        version: task.version,
        reason,
        status,
        completedOn: completedOn || null,
        documentNumber: documentNumber.trim() || null,
        remarks: remarks.trim() || null,
      },
    }),
    onSuccess: async () => {
      setReason("");
      setMessage(`${TASK_LABEL[task.taskType]} saved. Booking status was not changed.`);
      await onSaved();
    },
    onError: (error) => setMessage(errorMessage(error)),
  });
  return (
    <form className="flex flex-col gap-2 border p-3" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
      <p className="font-medium">{TASK_LABEL[task.taskType]} <StatusBadge status={task.status} /></p>
      {editable ? (
        <>
          <label className="flex flex-col gap-1 text-sm">Status
            <select className="border px-2 py-1" value={status} onChange={(event) => setStatus(event.target.value as "pending" | "completed")}>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Completed on
            <input className="w-full border px-2 py-1" type="date" value={completedOn} onChange={(event) => setCompletedOn(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">Document number
            <input className="w-full border px-2 py-1" value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">Remarks
            <input className="w-full border px-2 py-1" value={remarks} onChange={(event) => setRemarks(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">Reason (required)
            <input className="w-full border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
          </label>
          <button type="submit" disabled={!reason.trim() || mutation.isPending}>Save task</button>
        </>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </form>
  );
}

function Choice({ label, value, options, onChange, required = false, current }: { label: string; value: string; options: Named[]; onChange: (value: string) => void; required?: boolean; current?: Named }) {
  const items = current && !options.some((option) => option.id === current.id) ? [current, ...options] : options;
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label} {required ? "(required)" : "(optional)"}
      <select className="w-full border px-2 py-1" required={required} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{required ? "Select" : "None"}</option>
        {items.map((option) => <option key={option.id} value={option.id}>{optionLabel(option)}</option>)}
      </select>
    </label>
  );
}

function Snapshot({ title, name, email, phone }: { title: string; name: string | null; email: string | null; phone: string | null }) {
  if (!name) return <p>{title}: None</p>;
  return <p>{title}: {name}{email ? `, ${email}` : ""}{phone ? `, ${phone}` : ""}</p>;
}

function StatusBadge({ status }: { status: BookingStatus | TaskStatus }) {
  const text = status === "draft" ? "Draft" : status === "cancelled" ? "Cancelled" : status === "completed" ? "Completed" : "Pending";
  const variant = status === "cancelled" ? "destructive" : status === "completed" ? "success" : status === "pending" ? "warning" : "info";
  return <Badge variant={variant}>{text}</Badge>;
}

function ErrorText({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <p role="alert">{errorMessage(error)}</p>
      <button type="button" onClick={onRetry}>Retry</button>
    </div>
  );
}

function useOptions(token: string, path: string) {
  return useQuery({
    queryKey: ["freight-options", path],
    enabled: Boolean(path),
    retry: false,
    queryFn: () => api<{ items: Named[] }>(path, token).then((body) => body.items),
  });
}

function optionLabel(option: Named): string {
  if (option.voyageNumber) return option.voyageNumber;
  if (option.contactName) return option.contactName;
  return label(option.code, option.companyName);
}

function historyValue(fieldName: string, value: string | null): string {
  if (!value) return "—";
  if (fieldName.endsWith("Id")) return "Reference";
  return value;
}

function label(code: string | null | undefined, name: string | null | undefined): string {
  return [code, name].filter(Boolean).join(" ");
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
      ...(init?.body ? { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() } : {}),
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
