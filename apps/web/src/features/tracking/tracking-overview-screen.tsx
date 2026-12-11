"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { publicApiBaseUrl } from "@/config/public-env";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type PermissionEffect = "manage" | "view" | "deny";

type BookingEta = {
  eta: string | null;
  completeness: "Incomplete" | "Unknown" | null;
};

type TrackingEvent = {
  id: string;
  source: string;
  occurredAt: string;
  receivedAt: string;
  processingStatus: string;
  payload: unknown;
  proposals?: Proposal[];
  reviewHistory?: Array<{ id: string; reasonCode: string; reason: string }>;
};

type Proposal = {
  id: string;
  proposalStatus: string;
  versions: Array<{
    id: string;
    eta: string | null;
    trackingStatus: string | null;
    locationText: string | null;
    vesselId: string | null;
    voyageId: string | null;
  }>;
  decisions: Array<{ id: string; applied: boolean; historicalOnly: boolean; retroactive: boolean; reason: string }>;
};

type TrackingContainer = {
  id: string;
  containerNumberOriginal: string;
  containerNumberNormalized: string;
  trackingStatus: string | null;
  eta: string | null;
  delayed: boolean;
  version: number;
  events?: TrackingEvent[];
};

type TrackingBooking = {
  id: string;
  bookingNumber: string | null;
  status: "draft" | "cancelled";
  customerCode: string;
  customerCompanyName: string;
  voyageNumber: string;
  bookingEta: BookingEta;
  containers: TrackingContainer[];
};

type ListResponse = {
  items: TrackingBooking[];
  page: number;
  limit: number;
  total: number;
};

export function bookingEtaLabel(eta: BookingEta): string {
  if (eta.completeness === "Unknown") {
    return "Unknown";
  }
  const value = eta.eta ? formatBangkokDateTime(eta.eta) : "—";
  return eta.completeness === "Incomplete" ? `${value} · Incomplete` : value;
}

export function TrackingOverviewScreen({ bookingId }: { bookingId?: string }) {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<{ user?: { role?: string }; permissions: Record<string, PermissionEffect> }>("/api/v1/auth/session", token),
  });
  const canView = permits(session.data?.user?.role, session.data?.permissions ?? {}, "tracking.view", "view");
  const canApprove = permits(session.data?.user?.role, session.data?.permissions ?? {}, "tracking.approval.manage", "manage");

  if (!token) {
    return <Notice title="Tracking">Sign in required.</Notice>;
  }

  return (
    <div className="page-frame">
      <div className="page-heading">
        <div>
          <h1>Tracking</h1>
          <p className="page-lead">Freight booking containers, current status, and the event timeline.</p>
        </div>
      </div>
      {session.isLoading ? <p>Loading tracking.</p> : null}
      {session.isError ? <p role="alert">{message(session.error)}</p> : null}
      {session.isSuccess && !canView ? <p>You cannot view tracking.</p> : null}
      {session.isSuccess && canView ? (
        bookingId ? <TrackingDetail token={token} bookingId={bookingId} canApprove={canApprove} /> : <TrackingList token={token} />
      ) : null}
    </div>
  );
}

function TrackingList({ token }: { token: string }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["tracking", query, page],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (query.trim()) params.set("q", query.trim());
      return api<ListResponse>(`/api/v1/tracking?${params.toString()}`, token);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tracking Overview</CardTitle>
      </CardHeader>
      <CardContent>
        <label>
          Booking number
          <input
            aria-label="Booking number"
            className="border px-2 py-1"
            value={query}
            onChange={(event) => {
              setPage(1);
              setQuery(event.target.value);
            }}
          />
        </label>
        {list.isLoading ? <p>Loading tracking.</p> : null}
        {list.isError ? (
          <div>
            <p role="alert">{message(list.error)}</p>
            <button type="button" onClick={() => void list.refetch()}>Retry</button>
          </div>
        ) : null}
        {list.isSuccess && list.data.items.length === 0 ? <p>No tracking records.</p> : null}
        {list.isSuccess && list.data.items.length > 0 ? (
          <table>
            <caption>Tracking Overview</caption>
            <thead>
              <tr>
                <th>Booking</th>
                <th>Customer</th>
                <th>Container</th>
                <th>Status</th>
                <th>Container ETA</th>
                <th>Booking ETA</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.flatMap((booking) => {
                const rows = booking.containers.length > 0 ? booking.containers : [null];
                return rows.map((container, index) => (
                  <tr key={container?.id ?? booking.id}>
                    <td>
                      {index === 0 ? (
                        <Link href={`/tracking/${booking.id}`}>{booking.bookingNumber ?? booking.id}</Link>
                      ) : null}
                    </td>
                    <td>{index === 0 ? `${booking.customerCode} · ${booking.customerCompanyName}` : null}</td>
                    <td>{container?.containerNumberOriginal ?? "—"}</td>
                    <td>{container?.trackingStatus ?? "—"}</td>
                    <td>{container?.eta ? formatBangkokDateTime(container.eta) : "—"}</td>
                    <td>{index === 0 ? bookingEtaLabel(booking.bookingEta) : null}</td>
                  </tr>
                ));
              })}
            </tbody>
          </table>
        ) : null}
        <div className="mt-4 flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {page}</span>
          <button
            type="button"
            disabled={!list.data || page * 20 >= list.data.total}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </button>
        </div>
      </CardContent>
    </Card>
  );
}

function TrackingDetail({ token, bookingId, canApprove }: { token: string; bookingId: string; canApprove: boolean }) {
  const detail = useQuery({
    queryKey: ["tracking-booking", bookingId],
    retry: false,
    queryFn: () => api<TrackingBooking>(`/api/v1/freight-bookings/${bookingId}/tracking`, token),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tracking detail</CardTitle>
        <Link href="/tracking">Back to overview</Link>
      </CardHeader>
      <CardContent>
        {detail.isLoading ? <p>Loading tracking.</p> : null}
        {detail.isError ? (
          <div>
            <p role="alert">{message(detail.error)}</p>
            <button type="button" onClick={() => void detail.refetch()}>Retry</button>
          </div>
        ) : null}
        {detail.isSuccess ? (
          <div>
            <p>
              {detail.data.bookingNumber ?? detail.data.id}
              {" · "}
              {detail.data.customerCompanyName}
              {" · "}
              <Badge variant={detail.data.status === "draft" ? "success" : "neutral"}>{detail.data.status}</Badge>
            </p>
            <p>Booking ETA: {bookingEtaLabel(detail.data.bookingEta)}</p>
            {detail.data.containers.length === 0 ? <p>No containers.</p> : null}
            {detail.data.containers.map((container) => (
              <section key={container.id}>
                <h2>{container.containerNumberOriginal}</h2>
                <p>Status: {container.trackingStatus ?? "—"}</p>
                <p>Container ETA: {container.eta ? formatBangkokDateTime(container.eta) : "—"}</p>
                <p>Version: {container.version}</p>
                <h3>Timeline</h3>
                {(container.events ?? []).length === 0 ? <p>No tracking events.</p> : null}
                <ol>
                  {(container.events ?? []).map((event) => (
                    <li key={event.id}>
                      {formatBangkokDateTime(event.occurredAt)} · {event.processingStatus} · {event.source}
                      {(event.reviewHistory ?? []).map((review) => (
                        <p key={review.id}>{review.reasonCode}: {review.reason}</p>
                      ))}
                      {(event.proposals ?? []).map((proposal) => (
                        <ProposalReview
                          key={proposal.id}
                          token={token}
                          proposal={proposal}
                          containerVersion={container.version}
                          canApprove={canApprove}
                          onDone={() => void detail.refetch()}
                        />
                      ))}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            {canApprove ? (
              <BulkApproval
                token={token}
                containers={detail.data.containers}
                onDone={() => void detail.refetch()}
              />
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ProposalReview({
  token,
  proposal,
  containerVersion,
  canApprove,
  onDone,
}: {
  token: string;
  proposal: Proposal;
  containerVersion: number;
  canApprove: boolean;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const version = proposal.versions[0];
  const pending = proposal.proposalStatus === "Pending" && version;
  async function decide(path: "approve" | "reject") {
    setError(null);
    try {
      await api(`/api/v1/tracking-proposals/${proposal.id}/${path}`, token, {
        method: "POST",
        idempotencyKey: crypto.randomUUID(),
        body: path === "approve"
          ? { proposalVersionId: version?.id, version: containerVersion, reason }
          : { reason },
      });
      setReason("");
      onDone();
    } catch (caught) {
      setError(message(caught));
    }
  }
  return (
    <div>
      <p>Proposal {proposal.proposalStatus}</p>
      {proposal.versions.map((item) => (
        <p key={item.id}>
          Version {item.trackingStatus ?? "—"} · {item.eta ? formatBangkokDateTime(item.eta) : "—"} · {item.locationText ?? "—"}
        </p>
      ))}
      {proposal.decisions.map((decision) => (
        <p key={decision.id}>
          Decision {decision.applied ? "applied" : "not applied"}
          {decision.historicalOnly ? " · historical" : ""}
          {decision.retroactive ? " · retroactive" : ""}
          {" · "}
          {decision.reason}
        </p>
      ))}
      {canApprove && pending ? (
        <div>
          <label>
            Reason
            <input aria-label={`Reason for ${proposal.id}`} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <button type="button" onClick={() => void decide("approve")}>Approve</button>
          <button type="button" onClick={() => void decide("reject")}>Reject</button>
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

function BulkApproval({
  token,
  containers,
  onDone,
}: {
  token: string;
  containers: TrackingContainer[];
  onDone: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Array<{ proposalId: string; outcome: string | null }>>([]);
  const proposals = containers.flatMap((container) =>
    (container.events ?? []).flatMap((event) =>
      (event.proposals ?? [])
        .filter((proposal) => proposal.proposalStatus === "Pending" && proposal.versions[0])
        .map((proposal) => ({
          proposalId: proposal.id,
          proposalVersionId: proposal.versions[0]?.id ?? "",
          version: container.version,
        })),
    ),
  );
  async function submit() {
    setError(null);
    const chosen = proposals.filter((proposal) => selected.includes(proposal.proposalId));
    if (chosen.length === 0 || reason.trim() === "") {
      setError("Select a proposal and enter a reason.");
      return;
    }
    try {
      const accepted = await api<{ receiptId: string }>("/api/v1/tracking-proposals/bulk-approve", token, {
        method: "POST",
        idempotencyKey: crypto.randomUUID(),
        body: { items: chosen.map((proposal) => ({ ...proposal, reason })) },
      });
      let receipt = await api<{ completed: boolean; items: Array<{ proposalId: string; outcome: string | null }> }>(
        `/api/v1/tracking-proposals/bulk-receipts/${accepted.receiptId}`,
        token,
      );
      for (let attempt = 0; attempt < 8 && !receipt.completed; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        receipt = await api<{ completed: boolean; items: Array<{ proposalId: string; outcome: string | null }> }>(
          `/api/v1/tracking-proposals/bulk-receipts/${accepted.receiptId}`,
          token,
        );
      }
      setItems(receipt.items);
      onDone();
    } catch (caught) {
      setError(message(caught));
    }
  }
  if (proposals.length === 0) {
    return null;
  }
  return (
    <section>
      <h3>Bulk approval</h3>
      <p>Accepted does not mean every proposal succeeded.</p>
      {proposals.map((proposal) => (
        <label key={proposal.proposalId}>
          <input
            type="checkbox"
            checked={selected.includes(proposal.proposalId)}
            onChange={(event) => {
              setSelected((current) => event.target.checked
                ? [...current, proposal.proposalId]
                : current.filter((id) => id !== proposal.proposalId));
            }}
          />
          {proposal.proposalId}
        </label>
      ))}
      <label>
        Bulk reason
        <input aria-label="Bulk reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <button type="button" onClick={() => void submit()}>Submit bulk approval</button>
      {error ? <p role="alert">{error}</p> : null}
      {items.length > 0 ? (
        <ul>
          {items.map((item) => (
            <li key={item.proposalId}>{item.proposalId}: {item.outcome ?? "pending"}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Notice({ title, children }: { title: string; children: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p>{children}</p>
      </CardContent>
    </Card>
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
  options?: { method?: string; body?: unknown; idempotencyKey?: string },
): Promise<T> {
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: options?.method ?? "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...(options?.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
    },
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (!response.ok) {
    throw new Error(body?.message ?? "Request failed");
  }
  return body as T;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}
