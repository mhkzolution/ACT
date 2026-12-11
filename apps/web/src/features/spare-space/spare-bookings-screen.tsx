"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BackLink, PrimaryLink, ResetButton } from "@/components/ui/record-summary";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { publicApiBaseUrl } from "@/config/public-env";
import { DemoSummary } from "@/features/demo/demo-views";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";
import { QuantityTable, StatusMark, statusLabel } from "@/features/spare-space/spare-space-widgets";

type PermissionEffect = "manage" | "view" | "deny";

type SpareAllocation = {
  id: string;
  voyageId: string;
  voyageNumber?: string;
  etd?: string | null;
  actualBookingId?: string | null;
  containerType: string;
  quantity: number;
  status: string;
};

type SpareBooking = {
  id: string;
  reference?: string;
  monthlyPoolId: string | null;
  destinationId: string | null;
  destinationCode: string | null;
  destinationName: string | null;
  cancelledAt: string | null;
  cancelReason?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  allocations?: SpareAllocation[];
};

type PoolQuantity = {
  containerType: string;
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

type MonthlyPool = {
  id: string;
  destinationCode: string;
  destinationName: string;
  month: string;
  quantities: PoolQuantity[];
};

type VoyageOption = { id: string; voyageNumber: string };

type ReserveLine = { voyageId: string; containerType: string; quantity: string };

const CONTAINER_TYPES = ["20GP", "40DC", "40HC"] as const;
const REPEATED_RESERVE = "A spare booking that already has reserved allocations cannot be reserved again.";

type ScreenProps = {
  mode: "list" | "create" | "detail";
  bookingId?: string;
};

export function SpareBookingsScreen({ mode, bookingId }: ScreenProps) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const role = session.data?.user?.role;
  const permissions = session.data?.permissions ?? {};
  const canUpdate = permits(role, permissions, "spare_space.update", "manage");
  const canView = permits(role, permissions, "spare_space.view", "view");

  if (!token) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Spare bookings</CardTitle>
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
          <h1>Spare bookings</h1>
          <p className="page-lead">Space held against a monthly pool, with the voyage allocations on each booking.</p>
        </div>
        <Link href="/monthly-pools">Monthly pools</Link>
        {mode !== "list" ? <BackLink href="/spare-bookings" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/spare-bookings/new">Create spare booking</PrimaryLink> : null}
      </div>
      {session.isSuccess && !canView ? <p>You cannot view spare bookings.</p> : null}
      {mode === "list" && canView ? <BookingList token={token} /> : null}
      {mode === "create" && canUpdate ? <CreateBooking token={token} /> : null}
      {mode === "create" && session.isSuccess && !canUpdate ? <p>You cannot create a spare booking.</p> : null}
      {mode === "detail" && bookingId && canView ? (
        <BookingDetail token={token} id={bookingId} canReserve={canUpdate} />
      ) : null}
    </div>
  );
}

type SpareHistoryEvent = {
  id: string;
  event: string;
  containerType: string;
  quantity: number;
  reason: string | null;
  createdAt: string;
};

const spareBookingHelper = createDataColumns<SpareBooking>();
const spareBookingColumns = spareBookingHelper.columns([
  spareBookingHelper.display({
    id: "booking",
    header: "Spare booking",
    cell: (info) => <Link href={`/spare-bookings/${info.row.original.id}`}>{spareBookingLabel(info.row.original)}</Link>,
  }),
  spareBookingHelper.display({
    id: "destination",
    header: "Destination",
    cell: (info) => {
      const booking = info.row.original;
      return booking.destinationCode
        ? `${booking.destinationCode} ${booking.destinationName ?? ""}`.trim()
        : "No monthly pool is linked.";
    },
  }),
  spareBookingHelper.display({
    id: "allocations",
    header: "Allocations",
    cell: (info) => allocationSummary(info.row.original.allocations ?? []),
  }),
  spareBookingHelper.display({
    id: "status",
    header: "Status",
    cell: (info) => (info.row.original.cancelledAt ? <StatusMark status="cancelled" /> : "Not cancelled"),
  }),
]);

const allocationHelper = createDataColumns<SpareAllocation>();
const allocationColumns = allocationHelper.columns([
  allocationHelper.accessor("voyageNumber", {
    header: "Voyage",
    cell: (info) => info.getValue() ?? "Voyage",
  }),
  allocationHelper.accessor("etd", {
    header: "ETD (Asia/Bangkok)",
    cell: (info) => {
      const etd = info.getValue();
      return etd ? formatHistoryTime(etd) : "—";
    },
  }),
  allocationHelper.accessor("containerType", { header: "Container" }),
  allocationHelper.accessor("quantity", { header: "Quantity" }),
  allocationHelper.accessor("status", {
    header: "Status",
    cell: (info) => <StatusMark status={info.getValue()} />,
  }),
  allocationHelper.display({
    id: "actualBooking",
    header: "Actual booking",
    cell: (info) => {
      const actualBookingId = info.row.original.actualBookingId;
      return actualBookingId ? <Link href={`/actual-bookings/${actualBookingId}`}>Open actual booking</Link> : "None";
    },
  }),
]);

const spareHistoryHelper = createDataColumns<SpareHistoryEvent>();
const spareHistoryColumns = spareHistoryHelper.columns([
  spareHistoryHelper.accessor("containerType", { header: "Container" }),
  spareHistoryHelper.accessor("event", {
    header: "Event",
    cell: (info) => statusLabel(info.getValue()),
  }),
  spareHistoryHelper.accessor("quantity", { header: "Quantity" }),
  spareHistoryHelper.accessor("reason", {
    header: "Reason",
    cell: (info) => info.getValue() ?? "—",
  }),
  spareHistoryHelper.accessor("createdAt", {
    header: "When (Asia/Bangkok)",
    cell: (info) => formatHistoryTime(info.getValue()),
  }),
]);

function BookingList({ token }: { token: string }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("all");
  const query = useQuery({
    queryKey: ["spare-bookings", page],
    retry: false,
    queryFn: () => api<{ items: SpareBooking[]; total: number }>(`/api/v1/spare-bookings?page=${page}&limit=20`, token),
  });
  const visible = (query.data?.items ?? []).filter((booking) => matchesBookingFilter(booking, status));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Spare booking list</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <DemoSummary module="spare" />
        <div className="table-toolbar">
        <label className="toolbar-field flex flex-col gap-1 text-sm">
          Filter this page by status
          <select className="border px-2 py-1" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All</option>
            <option value="open">Not cancelled</option>
            <option value="cancelled">Cancelled</option>
            <option value="reserved">Has a reserved allocation</option>
            <option value="confirmed">Has a confirmed allocation</option>
          </select>
        </label>
        <ResetButton onClick={() => setStatus("all")} />
        </div>
        <p className="text-sm">The filter applies to the spare bookings already loaded on this page.</p>
        {query.isLoading ? <p>Loading spare bookings.</p> : null}
        {query.isError ? (
          <div className="flex flex-col gap-2">
            <p role="alert">{errorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()}>Retry</button>
          </div>
        ) : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No spare bookings.</p> : null}
        {query.isSuccess && query.data.items.length > 0 && visible.length === 0 ? <p>No spare bookings match this filter.</p> : null}
        {visible.length > 0 ? (
          <DataTable columns={spareBookingColumns} data={visible} minWidth="40rem" getRowId={(booking) => booking.id} />
        ) : null}
        {query.data && query.data.total > 20 ? (
          <div className="flex gap-3">
            <button type="button" disabled={page === 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
            <button type="button" disabled={page * 20 >= query.data.total} onClick={() => setPage((current) => current + 1)}>Next</button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function spareBookingLabel(booking: SpareBooking): string {
  const place = booking.destinationCode
    ? `${booking.destinationCode} ${booking.destinationName ?? ""}`.trim()
    : "Unlinked spare booking";
  const reference = booking.reference ? `${booking.reference} · ` : "";
  return `${reference}${place} · ${formatHistoryTime(booking.createdAt)}`;
}

function allocationSummary(allocations: SpareAllocation[]): string {
  if (allocations.length === 0) {
    return "No allocations";
  }
  return allocations.map((allocation) => `${allocation.voyageNumber ?? "Voyage"} ${allocation.containerType} ${allocation.quantity} ${statusLabel(allocation.status)}`).join(", ");
}

function matchesBookingFilter(booking: SpareBooking, status: string): boolean {
  const allocations = booking.allocations ?? [];
  if (status === "open") return !booking.cancelledAt;
  if (status === "cancelled") return Boolean(booking.cancelledAt);
  if (status === "reserved") return allocations.some((allocation) => allocation.status === "reserved");
  if (status === "confirmed") return allocations.some((allocation) => allocation.status === "confirmed");
  return true;
}

function CreateBooking({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => api<SpareBooking>("/api/v1/spare-bookings", token, { method: "POST", body: {} }),
    onSuccess: (booking) => {
      router.push(`/spare-bookings/${booking.id}`);
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Create spare booking</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            mutation.mutate();
          }}
        >
          <p>This creates an empty spare booking.</p>
          {error ? <p role="alert">{error}</p> : null}
          <button type="submit" disabled={mutation.isPending}>Create spare booking</button>
        </form>
      </CardContent>
    </Card>
  );
}

function BookingDetail({ token, id, canReserve }: { token: string; id: string; canReserve: boolean }) {
  const client = useQueryClient();
  const booking = useQuery({
    queryKey: ["spare-booking", id],
    retry: false,
    queryFn: () => api<SpareBooking>(`/api/v1/spare-bookings/${id}`, token),
  });
  const history = useQuery({
    queryKey: ["spare-booking-history", id],
    enabled: booking.isSuccess,
    retry: false,
    queryFn: () => api<{ items: Array<{ id: string; event: string; containerType: string; quantity: number; reason: string | null; createdAt: string }> }>(
      `/api/v1/spare-bookings/${id}/history`,
      token,
    ),
  });
  const allocations = booking.data?.allocations ?? [];
  const reservedAllocations = allocations.filter((allocation) => allocation.status === "reserved");
  const canConfirm = canReserve && !booking.data?.cancelledAt && allocations.length > 0 && reservedAllocations.length === allocations.length;
  const canCancel = canReserve && !booking.data?.cancelledAt && allocations.every((allocation) => allocation.status === "reserved");
  const hasConfirmed = allocations.some((allocation) => allocation.status === "confirmed");
  const releasableAllocations = allocations.filter((allocation) => allocation.status === "reserved" || allocation.status === "confirmed");
  const pool = useQuery({
    queryKey: ["monthly-pool", booking.data?.monthlyPoolId],
    enabled: Boolean(booking.data?.monthlyPoolId),
    retry: false,
    queryFn: () => api<MonthlyPool>(`/api/v1/monthly-pools/${booking.data?.monthlyPoolId}`, token),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Spare booking</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {booking.isLoading ? <p>Loading spare booking.</p> : null}
        {booking.isError ? <p>{errorMessage(booking.error)}</p> : null}
        {booking.data ? (
          <>
            <p>{booking.data.monthlyPoolId ? "A monthly pool is linked." : "No monthly pool is linked."}</p>
            {pool.data ? <p>{pool.data.month} · {pool.data.destinationCode} {pool.data.destinationName}</p> : null}
            <p>
              {booking.data.destinationId
                ? `Destination ${booking.data.destinationCode} ${booking.data.destinationName}`
                : "Destination comes from the monthly pool."}
            </p>
            <p>{booking.data.cancelledAt ? `Cancelled ${formatHistoryTime(booking.data.cancelledAt)}` : "Not cancelled."}</p>
            {booking.data.cancelReason ? <p>Cancellation reason {booking.data.cancelReason}</p> : null}
            <p>Created {formatHistoryTime(booking.data.createdAt)}</p>
            <p>{REPEATED_RESERVE}</p>
            {pool.data ? <QuantityTable quantities={pool.data.quantities} /> : null}
            {allocations.length > 0 ? (
              <DataTable
                columns={allocationColumns}
                data={allocations}
                minWidth="40rem"
                getRowId={(allocation) => allocation.id}
                caption="Allocations on this spare booking. One spare booking can contain more than one allocation."
              />
            ) : <p>No allocations.</p>}
            {allocations.map((allocation) => (
              <AllocationHistory key={allocation.id} token={token} allocation={allocation} />
            ))}
            <p>Allocation history is the recorded events. It is not an as-of balance.</p>
            {history.isLoading ? <p>Loading history.</p> : null}
            {history.isError ? <p role="alert">{errorMessage(history.error)}</p> : null}
            {history.isSuccess && history.data.items.length === 0 ? <p>No spare booking history.</p> : null}
            {history.data && history.data.items.length > 0 ? (
              <DataTable
                columns={spareHistoryColumns}
                data={history.data.items}
                minWidth="36rem"
                getRowId={(item) => item.id}
              />
            ) : null}
            {canReserve && allocations.length === 0 ? (
              <ReserveForm token={token} bookingId={id} linkedPoolId={booking.data.monthlyPoolId} />
            ) : null}
            {canConfirm ? (
              <ConfirmForm token={token} bookingId={id} poolId={booking.data.monthlyPoolId} allocations={reservedAllocations} />
            ) : null}
            {canReserve && hasConfirmed ? (
              <p>Confirmed allocations cannot be cancelled through this operation.</p>
            ) : null}
            {canCancel && booking.data ? (
              <CancelForm token={token} bookingId={id} poolId={booking.data.monthlyPoolId} />
            ) : null}
            {canReserve
              ? releasableAllocations.map((allocation) => (
                <ReleaseForm
                  key={allocation.id}
                  token={token}
                  poolId={booking.data?.monthlyPoolId ?? null}
                  allocation={allocation}
                />
              ))
              : null}
            {canReserve
              ? allocations.filter((allocation) => allocation.status === "confirmed" && !allocation.actualBookingId).map((allocation) => (
                <LinkAllocationForm key={allocation.id} token={token} allocation={allocation} />
              ))
              : null}
            {allocations.some((allocation) => allocation.actualBookingId) ? (
              <p>
                Cancelling a linked Actual Booking cancels every active Actual Booking on this Spare Booking, releases every allocation, and cancels this Spare Booking. That confirmation is on the Actual Booking page.
              </p>
            ) : null}
          </>
        ) : null}
        <button type="button" onClick={() => void client.invalidateQueries({ queryKey: ["spare-booking", id] })}>
          Refresh
        </button>
      </CardContent>
    </Card>
  );
}

function ConfirmForm({
  token,
  bookingId,
  poolId,
  allocations,
}: {
  token: string;
  bookingId: string;
  poolId: string | null;
  allocations: SpareAllocation[];
}) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (key: string) => api(`/api/v1/spare-bookings/${bookingId}/confirm`, token, {
      method: "POST",
      body: {},
      headers: { "Idempotency-Key": key },
    }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["spare-booking", bookingId] });
      void client.invalidateQueries({ queryKey: ["spare-booking-history", bookingId] });
      void client.invalidateQueries({ queryKey: ["monthly-pool", poolId] });
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        const key = submissionKey ?? crypto.randomUUID();
        setSubmissionKey(key);
        mutation.mutate(key);
      }}
    >
      <p>These reserved allocations will be confirmed together.</p>
      {allocations.map((allocation) => (
        <p key={allocation.id}>
          Confirm {allocation.containerType} · {allocation.voyageNumber ?? allocation.voyageId} · quantity {allocation.quantity}
        </p>
      ))}
      <p>Confirm does not create an Actual Booking.</p>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={mutation.isPending}>Confirm</button>
    </form>
  );
}

function CancelForm({
  token,
  bookingId,
  poolId,
}: {
  token: string;
  bookingId: string;
  poolId: string | null;
}) {
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submission, setSubmission] = useState<{ key: string; payload: string } | null>(null);
  const trimmed = reason.trim();
  const mutation = useMutation({
    mutationFn: (input: { key: string; reason: string }) => api(`/api/v1/spare-bookings/${bookingId}/cancel`, token, {
      method: "POST",
      body: { reason: input.reason },
      headers: { "Idempotency-Key": input.key },
    }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["spare-booking", bookingId] });
      void client.invalidateQueries({ queryKey: ["spare-booking-history", bookingId] });
      void client.invalidateQueries({ queryKey: ["monthly-pool", poolId] });
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!accepted || trimmed.length === 0) {
          return;
        }
        setError(null);
        const payload = JSON.stringify({ reason: trimmed });
        const key = submission?.payload === payload ? submission.key : crypto.randomUUID();
        setSubmission({ key, payload });
        mutation.mutate({ key, reason: trimmed });
      }}
    >
      <p>Cancel before Confirm releases every remaining Reserved allocation.</p>
      <p>This is not Actual Booking Cancellation.</p>
      <label>
        Cancellation reason
        <input value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <label>
        <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
        {" "}
        Cancel this spare booking and release every remaining reserved allocation.
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" className="btn-cancel" disabled={!accepted || trimmed.length === 0 || mutation.isPending}>Cancel spare booking</button>
    </form>
  );
}

function ReleaseForm({
  token,
  poolId,
  allocation,
}: {
  token: string;
  poolId: string | null;
  allocation: SpareAllocation;
}) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const label = `${allocation.containerType} · ${allocation.voyageNumber ?? allocation.voyageId}`;
  const mutation = useMutation({
    mutationFn: (key: string) => api(`/api/v1/allocations/${allocation.id}/release`, token, {
      method: "POST",
      body: {},
      headers: { "Idempotency-Key": key },
    }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["spare-booking"] });
      void client.invalidateQueries({ queryKey: ["spare-booking-history"] });
      void client.invalidateQueries({ queryKey: ["monthly-pool", poolId] });
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!accepted) {
          return;
        }
        setError(null);
        const key = submissionKey ?? crypto.randomUUID();
        setSubmissionKey(key);
        mutation.mutate(key);
      }}
    >
      <p>Status {allocation.status}. Quantity {allocation.quantity}.</p>
      <p>Release returns the entire quantity to Available.</p>
      <p>Releasing a confirmed allocation does not require Actual Booking Cancellation.</p>
      <label>
        <input
          type="checkbox"
          checked={accepted}
          onChange={(event) => setAccepted(event.target.checked)}
        />
        {` Release the entire quantity of ${label}`}
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={!accepted || mutation.isPending}>{`Release ${label}`}</button>
    </form>
  );
}

function LinkAllocationForm({ token, allocation }: { token: string; allocation: SpareAllocation }) {
  const client = useQueryClient();
  const [actualBookingId, setActualBookingId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (key: string) => api(`/api/v1/allocations/${allocation.id}/link`, token, {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: { actualBookingId },
    }),
    onSuccess: async () => {
      setActualBookingId("");
      setSubmissionKey(null);
      await client.invalidateQueries({ queryKey: ["spare-booking"] });
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        const key = submissionKey ?? crypto.randomUUID();
        setSubmissionKey(key);
        mutation.mutate(key);
      }}
    >
      <p>Link {allocation.containerType} quantity {allocation.quantity}. The Actual Booking must use the same container type and quantity. The link cannot be removed.</p>
      <label className="flex flex-col gap-1 text-sm">
        Actual booking id
        <input className="border px-2 py-1" value={actualBookingId} onChange={(event) => setActualBookingId(event.target.value)} required />
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={mutation.isPending || actualBookingId.trim().length === 0}>Link actual booking</button>
    </form>
  );
}

function AllocationHistory({ token, allocation }: { token: string; allocation: SpareAllocation }) {
  const [open, setOpen] = useState(false);
  const label = `${allocation.voyageNumber ?? "Voyage"} ${allocation.containerType}`;
  const history = useQuery({
    queryKey: ["allocation-history", allocation.id],
    enabled: open,
    retry: false,
    queryFn: () => api<{ items: Array<{ id: string; event: string; quantity: number; reason: string | null; createdAt: string }> }>(
      `/api/v1/allocations/${allocation.id}/history`,
      token,
    ),
  });
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={() => setOpen(true)}>{`Show history for ${label}`}</button>
      {open && history.isLoading ? <p>Loading allocation history.</p> : null}
      {open && history.isError ? <p role="alert">{errorMessage(history.error)}</p> : null}
      {open && history.isSuccess && history.data.items.length === 0 ? <p>No allocation history.</p> : null}
      {open && history.data && history.data.items.length > 0 ? (
        <ul>
          {history.data.items.map((item) => (
            <li key={item.id}>{statusLabel(item.event)} {item.quantity}{item.reason ? ` · ${item.reason}` : ""} · {formatHistoryTime(item.createdAt)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ReserveForm({ token, bookingId, linkedPoolId }: { token: string; bookingId: string; linkedPoolId: string | null }) {
  const client = useQueryClient();
  const [poolId, setPoolId] = useState(linkedPoolId ?? "");
  const [lines, setLines] = useState<ReserveLine[]>([{ voyageId: "", containerType: "20GP", quantity: "1" }]);
  const [error, setError] = useState<string | null>(null);
  const [submission, setSubmission] = useState<{ key: string; payload: string } | null>(null);
  const pools = useQuery({
    queryKey: ["monthly-pools", "reserve"],
    enabled: !linkedPoolId,
    retry: false,
    queryFn: () => api<{ items: MonthlyPool[] }>("/api/v1/monthly-pools?page=1&limit=100", token),
  });
  const voyages = useQuery({
    queryKey: ["voyages", "reserve"],
    retry: false,
    queryFn: () => api<{ items: VoyageOption[] }>("/api/v1/voyages?page=1&limit=100", token),
  });
  const pool = useQuery({
    queryKey: ["monthly-pool", poolId],
    enabled: poolId.length > 0,
    retry: false,
    queryFn: () => api<MonthlyPool>(`/api/v1/monthly-pools/${poolId}`, token),
  });
  const mutation = useMutation({
    mutationFn: (input: { key: string; body: { monthlyPoolId: string; lines: Array<{ voyageId: string; containerType: string; quantity: number }> } }) =>
      api(`/api/v1/spare-bookings/${bookingId}/reserve`, token, {
        method: "POST",
        body: input.body,
        headers: { "Idempotency-Key": input.key },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["spare-booking", bookingId] });
      void client.invalidateQueries({ queryKey: ["spare-booking-history", bookingId] });
      void client.invalidateQueries({ queryKey: ["monthly-pool", poolId] });
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const problem = validateLines(lines);
        if (problem || poolId.length === 0) {
          setError(problem ?? "Choose the monthly pool.");
          return;
        }
        setError(null);
        const body = {
          monthlyPoolId: poolId,
          lines: lines.map((line) => ({
            voyageId: line.voyageId,
            containerType: line.containerType,
            quantity: Number(line.quantity),
          })),
        };
        const payload = JSON.stringify(body);
        const key = submission?.payload === payload ? submission.key : crypto.randomUUID();
        setSubmission({ key, payload });
        mutation.mutate({ key, body });
      }}
    >
      <p>Destination is inherited from the monthly pool. The request is all or nothing.</p>
      {linkedPoolId ? (
        <p>This spare booking already has its monthly pool.</p>
      ) : (
        <label className="flex flex-col gap-1">
          Monthly pool
          <select aria-label="Monthly pool" value={poolId} onChange={(event) => setPoolId(event.target.value)}>
            <option value="">Choose a monthly pool</option>
            {pools.data?.items.map((item) => (
              <option key={item.id} value={item.id}>{item.month} · {item.destinationCode} {item.destinationName}</option>
            ))}
          </select>
        </label>
      )}
      {pool.data ? (
        <div className="flex flex-col gap-1">
          <p>Destination {pool.data.destinationCode} {pool.data.destinationName}</p>
          <QuantityTable quantities={pool.data.quantities} />
        </div>
      ) : null}
      {lines.map((line, index) => (
        <div key={index} className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            Voyage
            <select
              aria-label={`Voyage ${index + 1}`}
              value={line.voyageId}
              onChange={(event) => updateLine(setLines, index, { voyageId: event.target.value })}
            >
              <option value="">Choose a voyage</option>
              {voyages.data?.items.map((voyage) => (
                <option key={voyage.id} value={voyage.id}>{voyage.voyageNumber}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Container type
            <select
              aria-label={`Container type ${index + 1}`}
              value={line.containerType}
              onChange={(event) => updateLine(setLines, index, { containerType: event.target.value })}
            >
              {CONTAINER_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Quantity
            <input
              aria-label={`Quantity ${index + 1}`}
              inputMode="numeric"
              value={line.quantity}
              onChange={(event) => updateLine(setLines, index, { quantity: event.target.value })}
            />
          </label>
          {lines.length > 1 ? (
            <button type="button" onClick={() => setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}>
              Remove line
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        onClick={() => setLines((current) => [...current, { voyageId: "", containerType: "20GP", quantity: "1" }])}
      >
        Add line
      </button>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={mutation.isPending}>Reserve</button>
    </form>
  );
}

function updateLine(
  setLines: (value: ReserveLine[] | ((current: ReserveLine[]) => ReserveLine[])) => void,
  index: number,
  patch: Partial<ReserveLine>,
): void {
  setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
}

function validateLines(lines: readonly ReserveLine[]): string | null {
  const seen = new Set<string>();
  for (const line of lines) {
    const quantity = Number(line.quantity);
    if (!line.voyageId || !Number.isInteger(quantity) || quantity < 1) {
      return "Enter a voyage and a whole quantity of at least 1.";
    }
    const key = `${line.voyageId}|${line.containerType}`;
    if (seen.has(key)) {
      return "Each voyage and container type can be reserved once.";
    }
    seen.add(key);
  }
  return null;
}

function formatHistoryTime(value: string): string {
  try {
    return formatBangkokDateTime(value);
  } catch {
    return value;
  }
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

async function api<T>(
  path: string,
  token: string | null,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> },
): Promise<T> {
  const demo = takeDemoGet<T>(path, init?.method);
  if (demo !== undefined) {
    return demo;
  }
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string; code?: string } | null;
    const message = body?.message ?? "Request failed";
    throw new Error(body?.code === "IDEMPOTENCY_IN_PROGRESS" ? `${message} Retry the same action.` : message);
  }
  return response.json() as Promise<T>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}
