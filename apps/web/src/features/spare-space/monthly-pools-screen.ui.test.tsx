import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MonthlyPoolsScreen } from "./monthly-pools-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const poolId = "10000000-0000-4000-8000-000000000077";

const adminPermissions = {
  "spare_space.view": "manage",
  "spare_space.update": "manage",
};

const docPermissions = {
  "spare_space.view": "view",
  "spare_space.update": "deny",
};

const pool = {
  id: poolId,
  carrierId: "carrier",
  carrierCode: "MAEU",
  carrierName: "Maersk",
  destinationId: "destination",
  destinationCode: "DST-000001",
  destinationName: "Bangkok",
  month: "2026-12",
  version: 1,
  quantities: [
    { containerType: "20GP", agreedQuantity: 40, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 40 },
    { containerType: "40DC", agreedQuantity: 0, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 0 },
    { containerType: "40HC", agreedQuantity: 10, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 10 },
  ],
  createdAt: "2026-12-06T02:00:00.000Z",
  updatedAt: "2026-12-06T02:00:00.000Z",
};

function renderScreen(mode: "list" | "detail"): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MonthlyPoolsScreen mode={mode} poolId={mode === "detail" ? poolId : undefined} />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

describe("monthly pool screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows an empty monthly pool list", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      return json({ items: [], page: 1, limit: 20, total: 0 });
    });
    renderScreen("list");
    expect(await screen.findByText("No monthly pools.")).toBeTruthy();
    expect(screen.getByText("Create monthly pool")).toBeTruthy();
  });

  it("hides write controls from DOC and shows history", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: docPermissions });
      if (url.includes("/history")) {
        return json({
          items: [{
            id: "history",
            containerType: "20GP",
            previousAgreed: null,
            newAgreed: 40,
            actorUserId: "admin",
            reason: null,
            createdAt: "2026-12-06T02:00:00.000Z",
          }],
        });
      }
      return json(pool);
    });
    renderScreen("detail");
    const breakdown = await screen.findByRole("table", { name: "Quantity breakdown" });
    expect(within(breakdown).getByRole("row", { name: /20GP/ }).textContent).toContain("40");
    expect(within(breakdown).getByRole("row", { name: /40DC/ }).textContent).toContain("0");
    expect(within(breakdown).getByRole("columnheader", { name: "Available" })).toBeTruthy();
    expect(screen.queryByText("Change agreed quantity")).toBeNull();
    expect(screen.queryByText("Delete monthly pool")).toBeNull();
    expect(await screen.findByText(/Opening quantity/)).toBeTruthy();
  });

  it("submits an agreed quantity change for an administrator", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      if (init?.method === "POST") {
        bodies.push(JSON.parse(String(init.body)));
        return json({ ...pool, version: 2 });
      }
      return json(pool);
    });
    renderScreen("detail");
    expect(await screen.findByText("Change agreed quantity")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Increase" } });
    fireEvent.change(screen.getByLabelText("New agreed 40HC"), { target: { value: "12" } });
    fireEvent.click(screen.getByText("Change agreed quantity"));
    expect(await screen.findByText("Change agreed quantity")).toBeTruthy();
    expect(bodies).toEqual([
      {
        version: 1,
        reason: "Increase",
        quantities: [{ containerType: "40HC", agreedQuantity: 12 }],
      },
    ]);
  });

  it("filters the loaded monthly pool page by carrier", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      return json({
        items: [
          pool,
          { ...pool, id: "10000000-0000-4000-8000-000000000078", carrierCode: "HLCU", carrierName: "Hapag", month: "2026-11" },
        ],
        page: 1,
        limit: 20,
        total: 2,
      });
    });
    renderScreen("list");
    expect(await screen.findByRole("link", { name: "2026-12" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter this page by carrier"), { target: { value: "HLCU" } });
    expect(screen.queryByRole("link", { name: "2026-12" })).toBeNull();
    expect(screen.getByRole("link", { name: "2026-11" })).toBeTruthy();
  });
});
