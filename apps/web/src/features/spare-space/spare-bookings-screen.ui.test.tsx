import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SpareBookingsScreen } from "./spare-bookings-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const bookingId = "10000000-0000-4000-8000-000000000088";

const adminPermissions = {
  "spare_space.view": "manage",
  "spare_space.update": "manage",
};

const docPermissions = {
  "spare_space.view": "view",
  "spare_space.update": "deny",
};

const booking = {
  id: bookingId,
  monthlyPoolId: null,
  destinationId: null,
  destinationCode: null,
  destinationName: null,
  cancelledAt: null,
  version: 1,
  createdAt: "2026-12-06T02:00:00.000Z",
  updatedAt: "2026-12-06T02:00:00.000Z",
  createdByUserId: "admin",
};

function renderScreen(mode: "list" | "create" | "detail"): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SpareBookingsScreen mode={mode} bookingId={mode === "detail" ? bookingId : undefined} />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

describe("spare booking screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows an empty list and a create link for an editor", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      return json({ items: [], page: 1, limit: 20, total: 0 });
    });
    renderScreen("list");
    expect(await screen.findByText("No spare bookings.")).toBeTruthy();
    expect(screen.getByText("Create spare booking")).toBeTruthy();
    expect(screen.queryByText("Reserve")).toBeNull();
  });

  it("hides create from DOC and shows the unlinked booking", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: docPermissions });
      return json(booking);
    });
    renderScreen("detail");
    expect(await screen.findByText("No monthly pool is linked.")).toBeTruthy();
    expect(screen.getByText("Destination comes from the monthly pool.")).toBeTruthy();
    expect(screen.getByText("Not cancelled.")).toBeTruthy();
    expect(screen.queryByText("Create spare booking")).toBeNull();
    expect(screen.queryByText("Reserve")).toBeNull();
    expect(screen.queryByText("Confirm")).toBeNull();
    expect(screen.queryByRole("button", { name: /Release/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel spare booking" })).toBeNull();
  });

  it("creates an empty spare booking", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      bodies.push(init?.body ? JSON.parse(String(init.body)) : null);
      return json(booking);
    });
    renderScreen("create");
    fireEvent.click(await screen.findByRole("button", { name: "Create spare booking" }));
    await screen.findByRole("button", { name: "Create spare booking" });
    expect(bodies).toContainEqual({});
  });

  it("reuses one idempotency key for the same reserve and blocks a duplicate line", async () => {
    const poolId = "20000000-0000-4000-8000-000000000001";
    const voyageId = "30000000-0000-4000-8000-000000000001";
    const keys: string[] = [];
    let reserveCalls = 0;
    let uuidCalls = 0;
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      uuidCalls += 1;
      return `00000000-0000-4000-8000-00000000000${uuidCalls}` as ReturnType<typeof crypto.randomUUID>;
    });
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/monthly-pools?")) {
        return json({
          items: [{
            id: poolId,
            destinationCode: "THBKK",
            destinationName: "Bangkok",
            month: "2026-12",
            quantities: [],
          }],
        });
      }
      if (url.includes(`/monthly-pools/${poolId}`)) {
        return json({
          id: poolId,
          destinationCode: "THBKK",
          destinationName: "Bangkok",
          month: "2026-12",
          quantities: [{ containerType: "20GP", agreedQuantity: 4, reservedQuantity: 0, confirmedQuantity: 0, availableQuantity: 4 }],
        });
      }
      if (url.includes("/voyages")) return json({ items: [{ id: voyageId, voyageNumber: "V001" }] });
      if (url.includes("/reserve")) {
        reserveCalls += 1;
        keys.push(String(new Headers(init?.headers).get("Idempotency-Key")));
        if (reserveCalls === 1) {
          return json({ statusCode: 409, message: "Idempotency request is still in progress", code: "IDEMPOTENCY_IN_PROGRESS" }, 409);
        }
        return json({ spareBookingId: bookingId, monthlyPoolId: poolId, destinationId: "dest", allocations: [] });
      }
      return json({ ...booking, allocations: [] });
    });
    renderScreen("detail");
    expect(await screen.findByText("A spare booking that already has reserved allocations cannot be reserved again.")).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Monthly pool"), { target: { value: poolId } });
    expect(await screen.findByRole("columnheader", { name: "Available" })).toBeTruthy();
    expect(screen.getByRole("row", { name: /20GP/ }).textContent).toContain("4");
    expect(screen.getByText("Destination THBKK Bangkok")).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Voyage 1"), { target: { value: voyageId } });
    fireEvent.click(screen.getByRole("button", { name: "Add line" }));
    fireEvent.change(screen.getByLabelText("Voyage 2"), { target: { value: voyageId } });
    fireEvent.click(screen.getByRole("button", { name: "Reserve" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Each voyage and container type can be reserved once.");
    expect(reserveCalls).toBe(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove line" })[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Reserve" }));
    expect(await screen.findByText("Idempotency request is still in progress Retry the same action.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reserve" }));
    await waitFor(() => expect(keys.length).toBe(2));
    expect(keys).toEqual([
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000001",
    ]);
    fireEvent.change(screen.getByLabelText("Quantity 1"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Reserve" }));
    await waitFor(() => expect(keys.length).toBe(3));
    expect(keys[2]).toBe("00000000-0000-4000-8000-000000000002");
  });

  it("hides reserve when the booking already has reserved allocations", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      return json({
        ...booking,
        monthlyPoolId: "20000000-0000-4000-8000-000000000001",
        destinationId: "40000000-0000-4000-8000-000000000001",
        destinationCode: "THBKK",
        destinationName: "Bangkok",
        allocations: [{
          id: "50000000-0000-4000-8000-000000000001",
          voyageId: "30000000-0000-4000-8000-000000000001",
          voyageNumber: "V001",
          containerType: "20GP",
          quantity: 4,
          status: "reserved",
        }],
      });
    });
    renderScreen("detail");
    expect(await screen.findByRole("cell", { name: "V001" })).toBeTruthy();
    expect(screen.getByText("Reserved")).toBeTruthy();
    expect(screen.getByText("A spare booking that already has reserved allocations cannot be reserved again.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reserve" })).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(screen.getByText("These reserved allocations will be confirmed together.")).toBeTruthy();
    expect(screen.getByText("Confirm does not create an Actual Booking.")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Release the entire quantity of 20GP · V001" })).toBeTruthy();
    expect(screen.getByText("Release returns the entire quantity to Available.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Release 20GP · V001" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByLabelText("Quantity")).toBeNull();
  });

  it("reuses the confirm idempotency key for the same submission", async () => {
    const keys: string[] = [];
    let calls = 0;
    let uuidCalls = 0;
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      uuidCalls += 1;
      return `00000000-0000-4000-8000-00000000010${uuidCalls}` as ReturnType<typeof crypto.randomUUID>;
    });
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/monthly-pools/")) {
        return json({
          id: "20000000-0000-4000-8000-000000000001",
          destinationCode: "THBKK",
          destinationName: "Bangkok",
          month: "2026-12",
          quantities: [{ containerType: "20GP", agreedQuantity: 4, reservedQuantity: 4, confirmedQuantity: 0, availableQuantity: 0 }],
        });
      }
      if (url.includes("/confirm")) {
        calls += 1;
        keys.push(String(new Headers(init?.headers).get("Idempotency-Key")));
        expect(init?.body).toBe("{}");
        if (calls === 1) {
          return json({ statusCode: 409, message: "Idempotency request is still in progress", code: "IDEMPOTENCY_IN_PROGRESS" }, 409);
        }
        return json({
          spareBookingId: bookingId,
          allocations: [],
          quantities: [{ containerType: "20GP", agreedQuantity: 4, reservedQuantity: 0, confirmedQuantity: 4, availableQuantity: 0 }],
        });
      }
      return json({
        ...booking,
        monthlyPoolId: "20000000-0000-4000-8000-000000000001",
        destinationId: "40000000-0000-4000-8000-000000000001",
        destinationCode: "THBKK",
        destinationName: "Bangkok",
        allocations: [{
          id: "50000000-0000-4000-8000-000000000001",
          voyageId: "30000000-0000-4000-8000-000000000001",
          voyageNumber: "V001",
          containerType: "20GP",
          quantity: 4,
          status: "reserved",
        }],
      });
    });
    renderScreen("detail");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("Idempotency request is still in progress Retry the same action.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(keys.length).toBe(2));
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).toBe("00000000-0000-4000-8000-000000000101");
  });

  it("offers release for a confirmed allocation and keeps the quantity whole", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      return json({
        ...booking,
        monthlyPoolId: "20000000-0000-4000-8000-000000000001",
        allocations: [{
          id: "50000000-0000-4000-8000-000000000001",
          voyageId: "30000000-0000-4000-8000-000000000001",
          voyageNumber: "V001",
          containerType: "20GP",
          quantity: 4,
          status: "confirmed",
        }],
      });
    });
    renderScreen("detail");
    expect(await screen.findByRole("cell", { name: "V001" })).toBeTruthy();
    expect(screen.getByText("Confirmed")).toBeTruthy();
    expect(screen.getByText("Status confirmed. Quantity 4.")).toBeTruthy();
    expect(screen.getByText("Releasing a confirmed allocation does not require Actual Booking Cancellation.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect((screen.getByRole("button", { name: "Release 20GP · V001" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("reuses the release idempotency key for the same submission", async () => {
    const keys: string[] = [];
    let calls = 0;
    let uuidCalls = 0;
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      uuidCalls += 1;
      return `00000000-0000-4000-8000-00000000020${uuidCalls}` as ReturnType<typeof crypto.randomUUID>;
    });
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/release")) {
        calls += 1;
        keys.push(String(new Headers(init?.headers).get("Idempotency-Key")));
        expect(init?.body).toBe("{}");
        if (calls === 1) {
          return json({ statusCode: 409, message: "Idempotency request is still in progress", code: "IDEMPOTENCY_IN_PROGRESS" }, 409);
        }
        return json({ id: "50000000-0000-4000-8000-000000000001", status: "released", quantity: 4 });
      }
      return json({
        ...booking,
        monthlyPoolId: "20000000-0000-4000-8000-000000000001",
        allocations: [{
          id: "50000000-0000-4000-8000-000000000001",
          voyageId: "30000000-0000-4000-8000-000000000001",
          voyageNumber: "V001",
          containerType: "20GP",
          quantity: 4,
          status: "reserved",
        }],
      });
    });
    renderScreen("detail");
    const release = await screen.findByRole("button", { name: "Release 20GP · V001" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Release the entire quantity of 20GP · V001" }));
    fireEvent.click(release);
    expect(await screen.findByText("Idempotency request is still in progress Retry the same action.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Release 20GP · V001" }));
    await waitFor(() => expect(keys.length).toBe(2));
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).toBe("00000000-0000-4000-8000-000000000201");
  });

  it("requires a reason and confirmation before cancelling reserved allocations", async () => {
    const keys: string[] = [];
    const bodies: unknown[] = [];
    let calls = 0;
    let uuidCalls = 0;
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      uuidCalls += 1;
      return `00000000-0000-4000-8000-00000000030${uuidCalls}` as ReturnType<typeof crypto.randomUUID>;
    });
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/cancel")) {
        calls += 1;
        keys.push(String(new Headers(init?.headers).get("Idempotency-Key")));
        bodies.push(init?.body ? JSON.parse(String(init.body)) : null);
        if (calls === 1) {
          return json({ statusCode: 409, message: "Idempotency request is still in progress", code: "IDEMPOTENCY_IN_PROGRESS" }, 409);
        }
        return json({ spareBookingId: bookingId, cancelReason: "Customer stopped", allocations: [] });
      }
      return json({
        ...booking,
        monthlyPoolId: "20000000-0000-4000-8000-000000000001",
        allocations: [{
          id: "50000000-0000-4000-8000-000000000001",
          voyageId: "30000000-0000-4000-8000-000000000001",
          voyageNumber: "V001",
          containerType: "20GP",
          quantity: 4,
          status: "reserved",
        }],
      });
    });
    renderScreen("detail");
    const button = await screen.findByRole("button", { name: "Cancel spare booking" });
    expect(screen.getByText("Cancel before Confirm releases every remaining Reserved allocation.")).toBeTruthy();
    expect(screen.getByText("This is not Actual Booking Cancellation.")).toBeTruthy();
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Customer stopped" } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Cancel this spare booking and release every remaining reserved allocation." }));
    fireEvent.click(button);
    expect(await screen.findByText("Idempotency request is still in progress Retry the same action.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel spare booking" }));
    await waitFor(() => expect(keys.length).toBe(2));
    expect(keys[0]).toBe(keys[1]);
    expect(bodies).toEqual([{ reason: "Customer stopped" }, { reason: "Customer stopped" }]);
    fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Another reason" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel spare booking" }));
    await waitFor(() => expect(keys.length).toBe(3));
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("hides cancellation when an allocation is confirmed", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      return json({
        ...booking,
        monthlyPoolId: "20000000-0000-4000-8000-000000000001",
        allocations: [{
          id: "50000000-0000-4000-8000-000000000001",
          voyageId: "30000000-0000-4000-8000-000000000001",
          voyageNumber: "V001",
          containerType: "20GP",
          quantity: 4,
          status: "confirmed",
        }],
      });
    });
    renderScreen("detail");
    expect(await screen.findByText("Confirmed allocations cannot be cancelled through this operation.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel spare booking" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });
});
