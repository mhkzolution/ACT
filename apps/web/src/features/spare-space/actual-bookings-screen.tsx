"use client";

import { formatBangkokDateTime } from "@act/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PrimaryLink } from "@/components/ui/record-summary";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { publicApiBaseUrl } from "@/config/public-env";
import { DemoActualBookingList } from "@/features/demo/demo-views";
import { isDemoDatasetEnabled } from "@/features/demo/demo-mode";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";
import { StatusMark } from "@/features/spare-space/spare-space-widgets";

type PermissionEffect = "manage" | "view" | "deny";

type ReductionRecord = {
  id: string;
  previousQuantity: number;
  newQuantity: number;
  returnedQuantity: number;
  reason: string;
  reasonKind: string;
  actorUserId: string;
  reducedAt: string;
};

type ActualBooking = {
  id: string;
  reference?: string;
  containerType: string;
  quantity: number;
  status: string;
  version: number;
  cancellationKind: string | null;
  cancelReason: string | null;
  initiatedByActualBookingId: string | null;
  allocationId: string | null;
  createdAt?: string;
  reductions?: ReductionRecord[];
};

type EligibleAllocation = {
  id: string;
  spareBookingId: string;
  voyageNumber: string | null;
  etd?: string | null;
  containerType: string;
  quantity: number;
  status: string;
};

type ScreenProps = { mode: "list" | "create" | "detail"; bookingId?: string };

export function ActualBookingsScreen({ mode, bookingId }: ScreenProps) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const role = session.data?.user?.role;
  const permissions = session.data?.permissions ?? {};
  const canBook = permits(role, permissions, "booking.update", "manage");
  const canLink = permits(role, permissions, "spare_space.update", "manage");
  const canView = permits(role, permissions, "spare_space.view", "view");

  if (!token) {
    return (
      <Card>
        <CardHeader><CardTitle>Actual bookings</CardTitle></CardHeader>
        <CardContent><p>Sign in required.</p></CardContent>
      </Card>
    );
  }

  return (
    <div className="page-frame">
      <div className="page-heading">
        <div>
          <h1>Actual bookings</h1>
          <p className="page-lead">Container quantities linked to a confirmed allocation when one exists.</p>
        </div>
        <Link href="/spare-bookings">Spare bookings</Link>
      </div>
      {session.isSuccess && !canView ? <p>You cannot view actual bookings.</p> : null}
      {mode === "list" && canView ? <ActualBookingIndex canCreate={canBook} /> : null}
      {mode === "create" && canBook ? <CreateActualBooking token={token} /> : null}
      {mode === "create" && session.isSuccess && !canBook ? <p>You cannot create an actual booking.</p> : null}
      {mode === "detail" && bookingId && canView ? (
        <ActualBookingDetail token={token} id={bookingId} canBook={canBook} canLink={canLink} />
      ) : null}
    </div>
  );
}

function ActualBookingIndex({ canCreate }: { canCreate: boolean }) {
  if (isDemoDatasetEnabled()) {
    return (
      <div className="flex flex-col gap-3">
        <DemoActualBookingList />
        {canCreate ? <PrimaryLink href="/actual-bookings/new">Create actual booking</PrimaryLink> : null}
      </div>
    );
  }
  return (
    <Card>
      <CardHeader><CardTitle>Actual booking records</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>Open an actual booking from the confirmed allocation it is linked to.</p>
        <p>There is no operation that lists every actual booking, so this page does not invent one.</p>
        <Link href="/spare-bookings">Spare bookings</Link>
        {canCreate ? <PrimaryLink href="/actual-bookings/new">Create actual booking</PrimaryLink> : null}
      </CardContent>
    </Card>
  );
}

function CreateActualBooking({ token }: { token: string }) {
  const router = useRouter();
  const [containerType, setContainerType] = useState("40HC");
  const [quantity, setQuantity] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => api<ActualBooking>("/api/v1/actual-bookings", token, {
      method: "POST",
      body: { containerType, quantity: Number(quantity) },
    }),
    onSuccess: (booking) => router.push(`/actual-bookings/${booking.id}`),
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <Card>
      <CardHeader><CardTitle>Create actual booking</CardTitle></CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            mutation.mutate();
          }}
        >
          <p>This creates an Actual Booking through the booking workflow. It does not reserve space and it does not link an allocation. Quantity is a whole number of containers.</p>
          <label className="flex flex-col gap-1 text-sm">
            Container type
            <select className="border px-2 py-1" value={containerType} onChange={(event) => setContainerType(event.target.value)}>
              <option value="20GP">20GP</option>
              <option value="40DC">40DC</option>
              <option value="40HC">40HC</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Quantity
            <input className="border px-2 py-1" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
          </label>
          {error ? <p role="alert">{error}</p> : null}
          <button type="submit" disabled={mutation.isPending || !/^[1-9]\d*$/.test(quantity)}>Create actual booking</button>
        </form>
      </CardContent>
    </Card>
  );
}

function ActualBookingDetail({
  token,
  id,
  canBook,
  canLink,
}: {
  token: string;
  id: string;
  canBook: boolean;
  canLink: boolean;
}) {
  const client = useQueryClient();
  const booking = useQuery({
    queryKey: ["actual-booking", id],
    retry: false,
    queryFn: () => api<ActualBooking>(`/api/v1/actual-bookings/${id}`, token),
  });
  const eligible = useQuery({
    queryKey: ["actual-booking-eligible", id],
    enabled: Boolean(booking.data && booking.data.status === "active" && !booking.data.allocationId),
    retry: false,
    queryFn: () => api<{ items: EligibleAllocation[] }>(`/api/v1/actual-bookings/${id}/eligible-allocations`, token),
  });
  return (
    <Card>
      <CardHeader><CardTitle>Actual booking</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3">
        {booking.isLoading ? <p>Loading actual booking.</p> : null}
        {booking.isError ? (
          <div className="flex flex-col gap-2">
            <p role="alert">{errorMessage(booking.error)}</p>
            <button type="button" onClick={() => void booking.refetch()}>Retry</button>
          </div>
        ) : null}
        {booking.data ? (
          <>
            <section className="detail-section">
              <h2>Booking information</h2>
              {booking.data.reference ? <p>Reference {booking.data.reference}</p> : null}
              <p>Status <StatusMark status={booking.data.status} /></p>
              {booking.data.createdAt ? <p>Created {formatBangkokDateTime(booking.data.createdAt)}</p> : null}
            </section>
            <section className="detail-section">
              <h2>Container quantity</h2>
              <p>{booking.data.containerType} quantity {booking.data.quantity}</p>
            </section>
            <section className="detail-section">
              <h2>Allocation information</h2>
              {booking.data.allocationId ? <p>An allocation is linked. This link cannot be removed or replaced.</p> : <p>No allocation is linked.</p>}
            </section>
            {booking.data.cancelReason || booking.data.cancellationKind ? (
              <section className="detail-section">
                <h2>Cancellation</h2>
                {booking.data.cancelReason ? <p>Cancellation reason {booking.data.cancelReason}</p> : null}
                {booking.data.cancellationKind === "system_cascade" ? <p>System Cascade Cancellation{booking.data.initiatedByActualBookingId ? ` from ${booking.data.initiatedByActualBookingId}` : ""}.</p> : null}
                {booking.data.cancellationKind === "reduction" ? <p>Cancelled by quantity reduction to zero. Other actual bookings and the spare booking were not cancelled.</p> : null}
              </section>
            ) : null}
            <ReductionHistory records={booking.data.reductions ?? []} />
            {canBook && canLink && booking.data.status === "active" && booking.data.allocationId ? (
              <ReduceQuantity token={token} booking={booking.data} onSaved={() => client.invalidateQueries({ queryKey: ["actual-booking", id] })} />
            ) : null}
            {canBook && booking.data.status === "active" ? (
              <EditActualBooking token={token} booking={booking.data} onSaved={() => client.invalidateQueries({ queryKey: ["actual-booking", id] })} />
            ) : null}
            {canLink && booking.data.status === "active" && !booking.data.allocationId ? (
              <EligibleAllocations
                token={token}
                bookingId={id}
                items={eligible.data?.items ?? []}
                loading={eligible.isLoading}
                loadError={eligible.isError ? errorMessage(eligible.error) : null}
                onRetry={() => void eligible.refetch()}
              />
            ) : null}
            {canBook && canLink && booking.data.status === "active" ? <CascadeCancel token={token} bookingId={id} /> : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function EditActualBooking({ token, booking, onSaved }: { token: string; booking: ActualBooking; onSaved: () => void }) {
  const [containerType, setContainerType] = useState(booking.containerType);
  const [quantity, setQuantity] = useState(String(booking.quantity));
  const [error, setError] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (key: string) => api<ActualBooking>(`/api/v1/actual-bookings/${booking.id}`, token, {
      method: "PATCH",
      headers: { "Idempotency-Key": key },
      body: { containerType, quantity: Number(quantity) },
    }),
    onSuccess: () => {
      setSubmissionKey(null);
      onSaved();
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
      <p>A linked Actual Booking must keep the same container type and quantity as its allocation.</p>
      <label className="flex flex-col gap-1 text-sm">
        Container type
        <select className="border px-2 py-1" value={containerType} disabled={Boolean(booking.allocationId)} onChange={(event) => setContainerType(event.target.value)}>
          <option value="20GP">20GP</option>
          <option value="40DC">40DC</option>
          <option value="40HC">40HC</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Quantity
        <input className="border px-2 py-1" inputMode="numeric" value={quantity} disabled={Boolean(booking.allocationId)} onChange={(event) => setQuantity(event.target.value)} required />
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={mutation.isPending || Boolean(booking.allocationId)}>Save actual booking</button>
    </form>
  );
}

function eligibleAllocationColumns({
  pendingId,
  linking,
  onLink,
}: {
  pendingId: string | null;
  linking: boolean;
  onLink: (allocationId: string) => void;
}) {
  const helper = createDataColumns<EligibleAllocation>();
  return helper.columns([
    helper.accessor("voyageNumber", {
      header: "Voyage",
      cell: (info) => info.getValue() ?? "Voyage",
    }),
    helper.accessor("containerType", { header: "Container" }),
    helper.accessor("quantity", { header: "Quantity" }),
    helper.accessor("status", {
      header: "Status",
      cell: (info) => <StatusMark status={info.getValue()} />,
    }),
    helper.display({
      id: "spareBooking",
      header: "Spare booking",
      cell: (info) => <Link href={`/spare-bookings/${info.row.original.spareBookingId}`}>Open spare booking</Link>,
    }),
    helper.display({
      id: "action",
      header: "Action",
      cell: (info) => {
        const allocationId = info.row.original.id;
        return (
          <button type="button" disabled={linking} onClick={() => onLink(allocationId)}>
            {pendingId === allocationId && linking ? "Linking" : "Link this allocation"}
          </button>
        );
      },
    }),
  ]);
}

function EligibleAllocations({
  token,
  bookingId,
  items,
  loading,
  loadError,
  onRetry,
}: {
  token: string;
  bookingId: string;
  items: EligibleAllocation[];
  loading: boolean;
  loadError: string | null;
  onRetry: () => void;
}) {
  const client = useQueryClient();
  const [linkError, setLinkError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (allocationId: string) => api(`/api/v1/allocations/${allocationId}/link`, token, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: { actualBookingId: bookingId },
    }),
      onSuccess: async () => {
      setPendingId(null);
      await client.invalidateQueries({ queryKey: ["actual-booking", bookingId] });
    },
    onError: (cause) => setLinkError(errorMessage(cause)),
  });
  return (
    <div className="flex flex-col gap-2">
      <p>Eligible confirmed allocations with the same container type and quantity. Only a confirmed allocation can be linked, and the link is one to one.</p>
      {loading ? <p>Loading eligible allocations.</p> : null}
      {loadError ? (
        <div className="flex flex-col gap-2">
          <p role="alert">{loadError}</p>
          <button type="button" onClick={onRetry}>Retry</button>
        </div>
      ) : null}
      {!loading && !loadError && items.length === 0 ? <p>No eligible allocations.</p> : null}
      {items.length > 0 ? (
        <DataTable
          columns={eligibleAllocationColumns({
            pendingId,
            linking: mutation.isPending,
            onLink: (allocationId) => {
              setLinkError(null);
              setPendingId(allocationId);
              mutation.mutate(allocationId);
            },
          })}
          data={items}
          minWidth="36rem"
          getRowId={(allocation) => allocation.id}
        />
      ) : null}
      {linkError ? <p role="alert">{linkError}</p> : null}
    </div>
  );
}

function ReductionHistory({ records }: { records: ReductionRecord[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h2>Reduction history</h2>
      {records.length === 0 ? <p>No reductions.</p> : null}
      {records.map((record) => (
        <p key={record.id}>
          Previous {record.previousQuantity}, new {record.newQuantity}, returned {record.returnedQuantity}. {record.reasonKind === "cancellation" ? "Cancellation reason" : "Reduction reason"} {record.reason}. Actor {record.actorUserId}. {record.reducedAt}.
        </p>
      ))}
    </div>
  );
}

function ReduceQuantity({
  token,
  booking,
  onSaved,
}: {
  token: string;
  booking: ActualBooking;
  onSaved: () => void;
}) {
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const parsed = /^[0-9]+$/.test(quantity) ? Number(quantity) : null;
  const isZero = parsed === 0;
  const validQuantity = parsed !== null && parsed >= 0 && parsed < booking.quantity;
  const trimmed = reason.trim();
  const returned = validQuantity && parsed !== null ? booking.quantity - parsed : null;
  const mutation = useMutation({
    mutationFn: (key: string) => api<{
      previousQuantity: number;
      newQuantity: number;
      returnedQuantity: number;
    }>(`/api/v1/actual-bookings/${booking.id}/reduce`, token, {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: {
        newQuantity: parsed,
        reason: trimmed,
        version: booking.version,
        confirmZero: isZero,
      },
    }),
    onSuccess: (body) => {
      setSubmissionKey(null);
      setResult(`Reduced from ${body.previousQuantity} to ${body.newQuantity}. Returned ${body.returnedQuantity}.`);
      onSaved();
    },
    onError: (cause) => {
      const message = errorMessage(cause);
      setError(message);
      if (cause instanceof RequestError) {
        setSubmissionKey(null);
      }
    },
  });
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!validQuantity || trimmed.length === 0 || (isZero && !accepted)) {
          return;
        }
        setError(null);
        setResult(null);
        const key = submissionKey ?? crypto.randomUUID();
        setSubmissionKey(key);
        mutation.mutate(key);
      }}
    >
      <h2>Reduce quantity</h2>
      <p>Current quantity {booking.quantity}. Container type {booking.containerType} does not change.</p>
      <label className="flex flex-col gap-1 text-sm">
        New quantity
        <input className="border px-2 py-1" inputMode="numeric" value={quantity} onChange={(event) => { setQuantity(event.target.value); setAccepted(false); }} required />
      </label>
      {returned !== null ? <p>Returned quantity {returned}.</p> : null}
      <label className="flex flex-col gap-1 text-sm">
        {isZero ? "Cancellation reason" : "Reduction reason"}
        <input className="border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
      </label>
      {isZero ? (
        <>
          <p>
            Reducing this actual booking to zero cancels only this actual booking and releases only its linked allocation. Other actual bookings stay unchanged. The parent spare booking stays unchanged. This is not a full cancellation.
          </p>
          <label>
            <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
            {" I understand this cancels only this actual booking."}
          </label>
        </>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {result ? <p>{result}</p> : null}
      {error === "Actual Booking changed before the command completed" ? <p>Reload the actual booking and review the latest quantity before trying again.</p> : null}
      <button
        type="submit"
        disabled={!validQuantity || trimmed.length === 0 || (isZero && !accepted) || mutation.isPending}
      >
        {mutation.isPending ? "Reducing quantity" : "Reduce quantity"}
      </button>
    </form>
  );
}

function CascadeCancel({ token, bookingId }: { token: string; bookingId: string }) {
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const trimmed = reason.trim();
  const mutation = useMutation({
    mutationFn: (key: string) => api(`/api/v1/actual-bookings/${bookingId}/cancel`, token, {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: { reason: trimmed },
    }),
    onSuccess: async () => {
      setSubmissionKey(null);
      await client.invalidateQueries({ queryKey: ["actual-booking", bookingId] });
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
      <p>
        This is not a single-record cancellation. It cancels this Actual Booking, cancels every other active Actual Booking on the same Spare Booking, releases every reserved and confirmed allocation on that Spare Booking, and cancels the Spare Booking. The same reason is stored. Other bookings are recorded as System Cascade Cancellation.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Cancellation reason
        <input className="border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
      </label>
      <label>
        <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
        {" I understand this cancels the whole Spare Booking and every linked Actual Booking."}
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" className="btn-cancel" disabled={!accepted || trimmed.length === 0 || mutation.isPending}>Cancel actual booking and spare booking</button>
    </form>
  );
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
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new RequestError(body?.message ?? "Request failed");
  }
  return response.json() as Promise<T>;
}

class RequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestError";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}
