"use client";

import { formatBangkokDateTime } from "@act/shared";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { ResetButton, SummaryGrid } from "@/components/ui/record-summary";
import {
  cutoffsForVoyage,
  demoActualBookings,
  demoCutoffRows,
  demoSummaries,
  demoTaskRows,
  recentDemoActivity,
  type DemoActualBooking,
} from "./catalog";
import { isDemoDatasetEnabled } from "./demo-mode";

export function DemoSummary({ module }: { module: string }) {
  if (!isDemoDatasetEnabled()) {
    return null;
  }
  return <SummaryGrid items={demoSummaries(module)} />;
}

export function OperationsOverview() {
  if (!isDemoDatasetEnabled()) {
    return null;
  }
  const tasks = demoTaskRows();
  const pending = tasks.filter((item) => item.status === "pending").length;
  const cutoffs = demoCutoffRows().filter((item) => item.cy).slice(0, 5);
  const available = demoSummaries("pools").find((item) => item.label === "Available containers")?.value ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <SummaryGrid
        items={[
          ...demoSummaries("freight").filter((item) => item.label !== "Pending DOC tasks"),
          { label: "Available containers", value: available },
          { label: "Upcoming CY cut-offs", value: cutoffs.length },
          { label: "Pending DOC tasks", value: pending },
        ]}
      />
      <Card>
        <CardHeader>
          <CardTitle>DOC tasks</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="page-lead">Tasks already stored on freight bookings. This view does not assign work or change booking status.</p>
          <DataTable
            columns={taskColumns}
            data={tasks}
            minWidth="40rem"
            getRowId={(item) => item.id}
            label="DOC tasks"
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Upcoming cut-offs</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={cutoffColumns}
            data={cutoffs}
            minWidth="42rem"
            getRowId={(item) => item.id}
            label="Upcoming cut-offs"
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={activityColumns}
            data={recentDemoActivity()}
            minWidth="48rem"
            getRowId={(item) => item.id}
            label="Recent activity"
          />
        </CardContent>
      </Card>
    </div>
  );
}

const taskHelper = createDataColumns<ReturnType<typeof demoTaskRows>[number]>();
const taskColumns = taskHelper.columns([
  taskHelper.accessor("task", { header: "Task" }),
  taskHelper.accessor("bookingNumber", {
    header: "Booking no.",
    cell: (info) => <Link href={`/freight-bookings/${info.row.original.bookingId}`}>{info.getValue()}</Link>,
  }),
  taskHelper.accessor("customer", { header: "Customer" }),
  taskHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusText status={info.getValue()} />,
  }),
]);

const cutoffHelper = createDataColumns<ReturnType<typeof demoCutoffRows>[number]>();
const cutoffColumns = cutoffHelper.columns([
  cutoffHelper.display({
    id: "voyage",
    header: "Vessel / voyage",
    cell: (info) => (
      <Link href={`/voyages/${info.row.original.voyageId}`}>
        {info.row.original.vessel} · {info.row.original.voyageNumber}
      </Link>
    ),
  }),
  cutoffHelper.accessor("cy", { header: "CY", cell: (info) => stamp(info.getValue()) }),
  cutoffHelper.accessor("si", { header: "SI/eSI", cell: (info) => stamp(info.getValue()) }),
  cutoffHelper.accessor("vgm", { header: "VGM", cell: (info) => stamp(info.getValue()) }),
  cutoffHelper.accessor("updatedAt", { header: "Updated", cell: (info) => stamp(info.getValue()) }),
]);

const activityHelper = createDataColumns<ReturnType<typeof recentDemoActivity>[number]>();
const activityColumns = activityHelper.columns([
  activityHelper.accessor("action", { header: "Action" }),
  activityHelper.accessor("reference", { header: "Reference" }),
  activityHelper.accessor("previousValue", { header: "Previous", cell: (info) => stampOrText(info.getValue()) }),
  activityHelper.accessor("newValue", { header: "New", cell: (info) => stampOrText(info.getValue()) }),
  activityHelper.accessor("reason", { header: "Reason" }),
  activityHelper.accessor("actor", { header: "Actor" }),
  activityHelper.accessor("at", { header: "When", cell: (info) => stamp(info.getValue()) }),
  activityHelper.accessor("source", { header: "Source" }),
]);

export function DemoActualBookingList() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return demoActualBookings.filter((item) => {
      const allocation = item.allocationId ? "linked" : "unlinked";
      const haystack = `${item.reference} ${item.containerType} ${allocation}`.toLowerCase();
      return (!status || item.status === status) && (!text || haystack.includes(text));
    });
  }, [query, status]);
  const pages = Math.max(1, Math.ceil(filtered.length / 8));
  const visible = filtered.slice((page - 1) * 8, page * 8);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Demonstration actual bookings</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DemoSummary module="actual" />
        <p className="page-lead">
          These fictional records open the existing actual-booking detail route. The live product still has no operation that lists every actual booking.
        </p>
        <div className="table-toolbar">
          <label className="flex flex-1 flex-col gap-1 text-sm">
            Search reference or container
            <input
              className="border px-2 py-1"
              value={query}
              onChange={(event) => {
                setPage(1);
                setQuery(event.target.value);
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Status
            <select
              className="border px-2 py-1"
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value);
              }}
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
          <ResetButton onClick={() => { setPage(1); setQuery(""); setStatus(""); }} />
        </div>
        {visible.length === 0 ? <p>No actual bookings match this filter.</p> : null}
        <DataTable columns={actualColumns} data={visible} minWidth="46rem" getRowId={(item) => item.id} label="Actual bookings" />
        <div className="pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      </CardContent>
    </Card>
  );
}

const actualHelper = createDataColumns<DemoActualBooking>();
const actualColumns = actualHelper.columns([
  actualHelper.accessor("reference", {
    header: "Actual booking no.",
    cell: (info) => <Link href={`/actual-bookings/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  actualHelper.accessor("containerType", { header: "Container" }),
  actualHelper.accessor("quantity", {
    header: "Quantity",
    cell: (info) => <span className="num">{info.getValue()}</span>,
  }),
  actualHelper.display({
    id: "allocation",
    header: "Linked allocation",
    cell: (info) => (info.row.original.allocationId ? "Linked" : "None"),
  }),
  actualHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusText status={info.getValue()} />,
  }),
  actualHelper.accessor("createdAt", {
    header: "Created",
    cell: (info) => stamp(info.getValue()),
  }),
]);

export function DemoCutoffBoard() {
  if (!isDemoDatasetEnabled()) {
    return null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Cut-off schedule</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="page-lead">Deadlines already stored on each voyage. This schedule does not send reminders.</p>
        <DataTable
          columns={cutoffColumns}
          data={demoCutoffRows()}
          minWidth="42rem"
          getRowId={(item) => item.id}
          label="Cut-off schedule"
        />
      </CardContent>
    </Card>
  );
}

export function DemoBookingCutoffs({ voyageId }: { voyageId: string }) {
  if (!isDemoDatasetEnabled()) {
    return null;
  }
  const rows = cutoffsForVoyage(voyageId);
  if (rows.length === 0) {
    return null;
  }
  const at = (type: "cy" | "si_esi" | "vgm") => rows.find((item) => item.cutoffType === type)?.cutoffAt ?? null;
  return (
    <section className="detail-section">
      <h2>Cut-off information</h2>
      <p>CY {stamp(at("cy"))}</p>
      <p>SI/eSI {stamp(at("si_esi"))}</p>
      <p>VGM {stamp(at("vgm"))}</p>
    </section>
  );
}

function StatusText({ status }: { status: string }) {
  const variant = status === "cancelled" ? "destructive" : status === "pending" ? "warning" : status === "completed" || status === "active" ? "success" : "info";
  const label = status === "active" ? "Active" : status === "cancelled" ? "Cancelled" : status === "pending" ? "Pending" : status === "completed" ? "Completed" : status;
  return <Badge variant={variant}>{label}</Badge>;
}

function stamp(value: string | null): string {
  if (!value) return "—";
  try {
    return formatBangkokDateTime(value);
  } catch {
    return value;
  }
}

function stampOrText(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return stamp(value);
  }
  return value;
}
