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
import { spareContextForPool } from "@/features/demo/catalog";
import { isDemoDatasetEnabled } from "@/features/demo/demo-mode";
import { takeDemoGet } from "@/features/demo/read-demo-get";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";
import { QuantityTable } from "@/features/spare-space/spare-space-widgets";

type PermissionEffect = "manage" | "view" | "deny";
type ContainerType = "20GP" | "40DC" | "40HC";

type Quantity = {
  containerType: ContainerType;
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

type MonthlyPool = {
  id: string;
  carrierId: string;
  carrierCode: string;
  carrierName: string;
  destinationId: string;
  destinationCode: string;
  destinationName: string;
  month: string;
  version: number;
  quantities: Quantity[];
  createdAt: string;
  updatedAt: string;
};

type HistoryItem = {
  id: string;
  containerType: ContainerType;
  previousAgreed: number | null;
  newAgreed: number;
  actorUserId: string;
  reason: string | null;
  createdAt: string;
};

type Option = { id: string; code: string; name: string };

const TYPES: ContainerType[] = ["20GP", "40DC", "40HC"];

type ScreenProps = {
  mode: "list" | "create" | "detail";
  poolId?: string;
};

export function MonthlyPoolsScreen({ mode, poolId }: ScreenProps) {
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
          <CardTitle>Monthly pools</CardTitle>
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
          <h1>Monthly pools</h1>
          <p className="page-lead">Agreed capacity by carrier, destination, and month. Available is agreed minus reserved minus confirmed.</p>
        </div>
        <Link href="/spare-bookings">Spare bookings</Link>
        {mode !== "list" ? <BackLink href="/monthly-pools" /> : null}
        {mode === "list" && canUpdate ? <PrimaryLink href="/monthly-pools/new">Create monthly pool</PrimaryLink> : null}
      </div>
      {session.isSuccess && !canView ? <p>You cannot view monthly pools.</p> : null}
      {mode === "list" && canView ? <PoolList token={token} /> : null}
      {mode === "create" && canUpdate ? <PoolForm token={token} /> : null}
      {mode === "create" && session.isSuccess && !canUpdate ? <p>You cannot create a monthly pool.</p> : null}
      {mode === "detail" && poolId && canView ? (
        <PoolDetail token={token} id={poolId} canUpdate={canUpdate} />
      ) : null}
    </div>
  );
}

const poolHelper = createDataColumns<MonthlyPool>();
const poolBase = [
  poolHelper.accessor("month", {
    header: "Month",
    cell: (info) => <Link href={`/monthly-pools/${info.row.original.id}`}>{info.getValue()}</Link>,
  }),
  poolHelper.display({
    id: "carrier",
    header: "Carrier",
    cell: (info) => `${info.row.original.carrierCode} ${info.row.original.carrierName}`,
  }),
  poolHelper.display({
    id: "destination",
    header: "Destination",
    cell: (info) => `${info.row.original.destinationCode} ${info.row.original.destinationName}`,
  }),
  poolHelper.display({
    id: "available20GP",
    header: "20GP",
    cell: (info) => quantitySummary(info.row.original, "20GP"),
  }),
  poolHelper.display({
    id: "available40DC",
    header: "40DC",
    cell: (info) => quantitySummary(info.row.original, "40DC"),
  }),
  poolHelper.display({
    id: "available40HC",
    header: "40HC",
    cell: (info) => quantitySummary(info.row.original, "40HC"),
  }),
];
const poolColumns = poolHelper.columns(poolBase);
const demoPoolColumns = poolHelper.columns([
  ...poolBase,
  poolHelper.display({
    id: "spare",
    header: "Spare booking",
    cell: (info) => {
      const spare = spareContextForPool(info.row.original.id);
      return spare ? <Link href={`/spare-bookings/${spare.id}`}>{spare.reference}</Link> : "—";
    },
  }),
  poolHelper.display({
    id: "voyage",
    header: "Voyage",
    cell: (info) => spareContextForPool(info.row.original.id)?.voyageNumber ?? "—",
  }),
]);

const poolHistoryHelper = createDataColumns<HistoryItem>();
const poolHistoryColumns = poolHistoryHelper.columns([
  poolHistoryHelper.accessor("containerType", { header: "Container" }),
  poolHistoryHelper.accessor("previousAgreed", {
    header: "Previous agreed",
    cell: (info) => info.getValue() ?? "—",
  }),
  poolHistoryHelper.accessor("newAgreed", { header: "New agreed" }),
  poolHistoryHelper.accessor("reason", {
    header: "Reason",
    cell: (info) => info.getValue() ?? "Opening quantity",
  }),
  poolHistoryHelper.accessor("createdAt", {
    header: "When (Asia/Bangkok)",
    cell: (info) => formatHistoryTime(info.getValue()),
  }),
  poolHistoryHelper.accessor("actorUserId", { header: "Actor" }),
]);

function PoolList({ token }: { token: string }) {
  const [page, setPage] = useState(1);
  const [month, setMonth] = useState("");
  const [carrier, setCarrier] = useState("");
  const [destination, setDestination] = useState("");
  const query = useQuery({
    queryKey: ["monthly-pools", page],
    retry: false,
    queryFn: () =>
      api<{ items: MonthlyPool[]; page: number; total: number }>(
        `/api/v1/monthly-pools?page=${page}&limit=20`,
        token,
      ),
  });
  const visible = (query.data?.items ?? []).filter((pool) => {
    const carrierText = `${pool.carrierCode} ${pool.carrierName}`.toLowerCase();
    const destinationText = `${pool.destinationCode} ${pool.destinationName}`.toLowerCase();
    return pool.month.includes(month.trim())
      && carrierText.includes(carrier.trim().toLowerCase())
      && destinationText.includes(destination.trim().toLowerCase());
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Monthly pool list</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DemoSummary module="pools" />
        <div className="table-toolbar">
          <label className="flex flex-col gap-1 text-sm">
            Filter this page by month
            <input className="border px-2 py-1" value={month} onChange={(event) => setMonth(event.target.value)} placeholder="YYYY-MM" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Filter this page by carrier
            <input className="border px-2 py-1" value={carrier} onChange={(event) => setCarrier(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Filter this page by destination
            <input className="border px-2 py-1" value={destination} onChange={(event) => setDestination(event.target.value)} />
          </label>
          <ResetButton onClick={() => { setMonth(""); setCarrier(""); setDestination(""); }} />
        </div>
        <p className="text-sm">The filter applies to the pools already loaded on this page.</p>
        {query.isLoading ? <p>Loading monthly pools.</p> : null}
        {query.isError ? (
          <div className="flex flex-col gap-2">
            <p role="alert">{errorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()}>Retry</button>
          </div>
        ) : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No monthly pools.</p> : null}
        {query.isSuccess && query.data.items.length > 0 && visible.length === 0 ? <p>No monthly pools match this filter.</p> : null}
        {visible.length > 0 ? (
          <DataTable
            columns={isDemoDatasetEnabled() ? demoPoolColumns : poolColumns}
            data={visible}
            minWidth="40rem"
            getRowId={(pool) => pool.id}
            caption="Carrier, destination, month, and available quantity by container type."
          />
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

function quantitySummary(pool: MonthlyPool, type: ContainerType) {
  const row = pool.quantities.find((quantity) => quantity.containerType === type);
  if (!row) return "—";
  return (
    <span className="qty-stack">
      <span className="qty qty-available">{row.availableQuantity} available</span>
      <span className="qty-meta">
        <span className="qty qty-agreed">{row.agreedQuantity} agreed</span>
        {" · "}
        <span className="qty qty-reserved">{row.reservedQuantity} reserved</span>
        {" · "}
        <span className="qty qty-confirmed">{row.confirmedQuantity} confirmed</span>
      </span>
    </span>
  );
}

function PoolForm({ token }: { token: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const carriers = useQuery({
    queryKey: ["carrier-options"],
    retry: false,
    queryFn: () => api<{ items: Option[] }>("/api/v1/carriers?page=1&limit=100", token),
  });
  const destinations = useQuery({
    queryKey: ["destination-options"],
    retry: false,
    queryFn: () => api<{ items: Option[] }>("/api/v1/destinations?page=1&limit=100", token),
  });
  const [carrierId, setCarrierId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [month, setMonth] = useState("");
  const [quantities, setQuantities] = useState<Record<ContainerType, string>>({
    "20GP": "0",
    "40DC": "0",
    "40HC": "0",
  });
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month.trim())) {
        throw new Error("Enter the month as YYYY-MM.");
      }
      if (TYPES.some((type) => !/^(0|[1-9]\d*)$/.test(quantities[type].trim()))) {
        throw new Error("Enter a whole number of 0 or more for each agreed quantity.");
      }
      return api<MonthlyPool>("/api/v1/monthly-pools", token, {
        method: "POST",
        body: {
          carrierId,
          destinationId,
          month,
          quantities: TYPES.map((containerType) => ({
            containerType,
            agreedQuantity: Number(quantities[containerType]),
          })),
        },
      });
    },
    onSuccess: async (pool) => {
      await client.invalidateQueries({ queryKey: ["monthly-pools"] });
      router.push(`/monthly-pools/${pool.id}`);
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Create monthly pool</CardTitle>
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
          <label className="flex flex-col gap-1 text-sm">
            Carrier
            <select className="border px-2 py-1" value={carrierId} onChange={(event) => setCarrierId(event.target.value)} required>
              <option value="">Select a carrier</option>
              {carriers.data?.items.map((carrier) => (
                <option key={carrier.id} value={carrier.id}>{carrier.code} {carrier.name}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Destination
            <select className="border px-2 py-1" value={destinationId} onChange={(event) => setDestinationId(event.target.value)} required>
              <option value="">Select a destination</option>
              {destinations.data?.items.map((destination) => (
                <option key={destination.id} value={destination.id}>{destination.code} {destination.name}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Month
            <input className="border px-2 py-1" value={month} onChange={(event) => setMonth(event.target.value)} placeholder="YYYY-MM" required />
          </label>
          {TYPES.map((type) => (
            <label key={type} className="flex flex-col gap-1 text-sm">
              Agreed {type}
              <input
                className="border px-2 py-1"
                inputMode="numeric"
                value={quantities[type]}
                onChange={(event) => setQuantities((current) => ({ ...current, [type]: event.target.value }))}
                required
              />
            </label>
          ))}
          {error ? <p role="alert">{error}</p> : null}
          <button type="submit" disabled={mutation.isPending}>Create monthly pool</button>
        </form>
      </CardContent>
    </Card>
  );
}

function PoolDetail({ token, id, canUpdate }: { token: string; id: string; canUpdate: boolean }) {
  const client = useQueryClient();
  const pool = useQuery({
    queryKey: ["monthly-pool", id],
    retry: false,
    queryFn: () => api<MonthlyPool>(`/api/v1/monthly-pools/${id}`, token),
  });
  const history = useQuery({
    queryKey: ["monthly-pool-history", id],
    retry: false,
    queryFn: () => api<{ items: HistoryItem[] }>(`/api/v1/monthly-pools/${id}/history`, token),
  });
  const [reason, setReason] = useState("");
  const [quantities, setQuantities] = useState<Record<ContainerType, string>>({
    "20GP": "",
    "40DC": "",
    "40HC": "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const mutation = useMutation({
    mutationFn: () => {
      const current = pool.data;
      if (!current) {
        throw new Error("Monthly pool is still loading.");
      }
      const changes = TYPES.flatMap((containerType) => {
        const value = quantities[containerType].trim();
        if (!value) {
          return [];
        }
        if (!/^(0|[1-9]\d*)$/.test(value)) {
          throw new Error(`Enter a whole number for ${containerType}.`);
        }
        return [{ containerType, agreedQuantity: Number(value) }];
      });
      if (changes.length === 0) {
        throw new Error("Enter at least one new agreed quantity.");
      }
      return api<MonthlyPool>(`/api/v1/monthly-pools/${id}/agreed-quantity`, token, {
        method: "POST",
        body: { version: current.version, reason, quantities: changes },
      });
    },
    onSuccess: async () => {
      setSaved(true);
      setReason("");
      setQuantities({ "20GP": "", "40DC": "", "40HC": "" });
      await client.invalidateQueries({ queryKey: ["monthly-pool", id] });
      await client.invalidateQueries({ queryKey: ["monthly-pool-history", id] });
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Monthly pool</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {pool.isLoading ? <p>Loading monthly pool.</p> : null}
          {pool.isError ? <p>{errorMessage(pool.error)}</p> : null}
          {pool.data ? (
            <>
              <p>{pool.data.month} · {pool.data.carrierCode} {pool.data.carrierName} · {pool.data.destinationCode} {pool.data.destinationName}</p>
              <p>Destination cannot be changed.</p>
              <QuantityTable quantities={pool.data.quantities} />
            </>
          ) : null}
          {canUpdate && pool.data ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                setError(null);
                setSaved(false);
                mutation.mutate();
              }}
            >
              <label className="flex flex-col gap-1 text-sm">
                Reason
                <input className="border px-2 py-1" value={reason} onChange={(event) => setReason(event.target.value)} required />
              </label>
              {TYPES.map((type) => (
                <label key={type} className="flex flex-col gap-1 text-sm">
                  New agreed {type}
                  <input
                    className="border px-2 py-1"
                    inputMode="numeric"
                    value={quantities[type]}
                    onChange={(event) => setQuantities((current) => ({ ...current, [type]: event.target.value }))}
                  />
                </label>
              ))}
              {error ? <p role="alert">{error}</p> : null}
              {saved ? <p role="status">Agreed quantity saved.</p> : null}
              <button type="submit" disabled={mutation.isPending}>Change agreed quantity</button>
            </form>
          ) : null}
          {canUpdate ? <DeletePool token={token} id={id} /> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {history.isLoading ? <p>Loading history.</p> : null}
          {history.isError ? <p>{errorMessage(history.error)}</p> : null}
          <p>Quantity history records each agreed-quantity change. It is not an as-of balance.</p>
          {history.isSuccess && history.data.items.length === 0 ? <p className="history-empty">No history.</p> : null}
          {history.data && history.data.items.length > 0 ? (
            <DataTable
              columns={poolHistoryColumns}
              data={history.data.items}
              minWidth="40rem"
              getRowId={(item) => item.id}
            />
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}

function DeletePool({ token, id }: { token: string; id: string }) {
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => api<{ deleted: true }>(`/api/v1/monthly-pools/${id}`, token, { method: "DELETE" }),
    onError: (cause) => setError(errorMessage(cause)),
  });
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        mutation.mutate();
      }}
    >
      <p>Any quantity history, any allocation, or a linked spare booking prevents deletion.</p>
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" className="btn-danger" disabled={mutation.isPending}>Delete monthly pool</button>
    </form>
  );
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
