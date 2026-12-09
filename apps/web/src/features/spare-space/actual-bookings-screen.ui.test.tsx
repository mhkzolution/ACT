import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActualBookingsScreen } from "./actual-bookings-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const bookingId = "10000000-0000-4000-8000-000000000099";

function renderScreen(mode: "list" | "detail" = "detail"): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ActualBookingsScreen mode={mode} bookingId={mode === "detail" ? bookingId : undefined} />
    </QueryClientProvider>,
  );
}

function json(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
}

describe("actual booking screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("requires the cascade acknowledgement and a reason before cancellation", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: { "booking.update": "manage", "spare_space.update": "manage", "spare_space.view": "manage" } });
      }
      if (url.includes("/eligible-allocations")) return json({ items: [] });
      return json({
        id: bookingId,
        containerType: "40HC",
        quantity: 2,
        status: "active",
        cancellationKind: null,
        cancelReason: null,
        initiatedByActualBookingId: null,
        allocationId: "allocation",
        version: 1,
        reductions: [],
      });
    });
    renderScreen();
    const button = await screen.findByRole("button", { name: "Cancel actual booking and spare booking" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/not a single-record cancellation/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Customer cancelled" } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("hides cancellation from DOC", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: { "booking.update": "deny", "spare_space.update": "deny", "spare_space.view": "view" } });
      }
      return json({
        id: bookingId,
        containerType: "40HC",
        quantity: 2,
        status: "active",
        cancellationKind: null,
        cancelReason: null,
        initiatedByActualBookingId: null,
        allocationId: null,
        version: 2,
        reductions: [{
          id: "reduction-1",
          previousQuantity: 4,
          newQuantity: 2,
          returnedQuantity: 2,
          reason: "Earlier reduction",
          reasonKind: "reduction",
          actorUserId: "actor-1",
          reducedAt: "2026-12-08T08:00:00.000Z",
        }],
      });
    });
    renderScreen();
    expect(await screen.findByText("No allocation is linked.")).toBeTruthy();
    expect(screen.queryByText("Cancel actual booking and spare booking")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reduce quantity" })).toBeNull();
    expect(screen.queryByText("Save actual booking")).toBeNull();
    expect(screen.getByText(/Earlier reduction/)).toBeTruthy();
  });

  it("does not send a reduction to zero until the warning is confirmed", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/auth/session")) {
        return json({ permissions: { "booking.update": "manage", "spare_space.update": "manage", "spare_space.view": "manage" } });
      }
      return json({
        id: bookingId,
        containerType: "40HC",
        quantity: 4,
        status: "active",
        cancellationKind: null,
        cancelReason: null,
        initiatedByActualBookingId: null,
        allocationId: "allocation",
        version: 3,
        reductions: [],
      });
    });
    renderScreen();
    const button = await screen.findByRole("button", { name: "Reduce quantity" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("New quantity"), { target: { value: "0" } });
    expect(screen.getByText(/releases only its linked allocation/)).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText("Cancellation reason")[0]!, { target: { value: "Stop this booking" } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some((call) => call.includes("/reduce"))).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: "I understand this cancels only this actual booking." }));
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the actual booking index without a create action for DOC", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: { "booking.update": "deny", "spare_space.update": "deny", "spare_space.view": "view" } });
      }
      return json({ items: [] });
    });
    renderScreen("list");
    expect(await screen.findByText("There is no operation that lists every actual booking, so this page does not invent one.")).toBeTruthy();
    expect(screen.queryByText("Create actual booking")).toBeNull();
  });

  it("offers create from the index when booking update is manage", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: { "booking.update": "manage", "spare_space.update": "manage", "spare_space.view": "manage" } });
      }
      return json({ items: [] });
    });
    renderScreen("list");
    expect(await screen.findByRole("link", { name: "Create actual booking" })).toBeTruthy();
  });
});
