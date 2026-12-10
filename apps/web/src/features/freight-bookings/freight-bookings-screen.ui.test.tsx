import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FreightBookingsScreen } from "./freight-bookings-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const bookingId = "10000000-0000-4000-8000-000000000031";
const customerId = "10000000-0000-4000-8000-000000000001";
const voyageId = "10000000-0000-4000-8000-000000000021";

const booking = {
  id: bookingId,
  bookingNumber: "AFDS-100",
  status: "draft",
  version: 1,
  customerId,
  customerCode: "CUS-000001",
  customerCompanyName: "Acme",
  voyageId,
  voyageNumber: "VY-100",
  shipperId: null,
  shipperCode: null,
  shipperCompanyName: null,
  consigneeId: null,
  consigneeCode: null,
  consigneeCompanyName: null,
  customerContactId: null,
  customerContactName: null,
  customerContactEmail: null,
  customerContactPhone: null,
  shipperContactId: null,
  shipperContactName: null,
  shipperContactEmail: null,
  shipperContactPhone: null,
  consigneeContactId: null,
  consigneeContactName: null,
  consigneeContactEmail: null,
  consigneeContactPhone: null,
  cancelReason: null,
  cancelledAt: null,
  createdAt: "2026-12-06T15:00:00.000Z",
};

function renderScreen(mode: "list" | "create" | "detail"): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FreightBookingsScreen mode={mode} bookingId={mode === "detail" ? bookingId : undefined} />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

describe("freight booking screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state and then an empty list", async () => {
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => { release = resolve; });
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: { "booking.view": "view", "booking.update": "manage" } });
      return pending;
    });
    renderScreen("list");
    expect(await screen.findByText("Loading freight bookings.")).toBeTruthy();
    release(await json({ items: [], page: 1, limit: 20, total: 0 }));
    expect(await screen.findByText("No freight bookings.")).toBeTruthy();
  });

  it("uses business labels and keeps the layout stacked", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: { "booking.view": "manage", "booking.update": "manage", "doc_task.manage": "manage" } });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/tasks")) return json({ items: [{ id: "10000000-0000-4000-8000-000000000041", taskType: "si", status: "pending", version: 1, completedOn: null, documentNumber: null, remarks: null }] });
      return json(booking);
    });
    renderScreen("detail");
    expect(await screen.findByRole("link", { name: "CUS-000001 Acme" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "VY-100" })).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.queryByText(bookingId)).toBeNull();
    expect(document.querySelector("main")?.className).toContain("flex-col");
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
  });

  it("hides edit and cancel from DOC and still shows the task form", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: { "booking.view": "view", "booking.update": "deny", "doc_task.manage": "manage" } });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/tasks")) return json({ items: [{ id: "10000000-0000-4000-8000-000000000041", taskType: "vgm", status: "pending", version: 1, completedOn: null, documentNumber: null, remarks: null }] });
      return json(booking);
    });
    renderScreen("detail");
    expect(await screen.findByText(/VGM/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save task" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit draft" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
  });

  it("requires a customer, a voyage, and a container number before saving a draft", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: { "booking.update": "manage" } });
      return json({ items: [] });
    });
    renderScreen("create");
    const button = await screen.findByRole("button", { name: "Save draft" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("Enter a container number.");
    expect(screen.getAllByLabelText("Container number")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add container" }));
    expect(screen.getAllByLabelText("Container number")).toHaveLength(2);
    const [remove] = screen.getAllByRole("button", { name: "Remove" });
    if (!remove) {
      throw new Error("Remove control is missing");
    }
    fireEvent.click(remove);
    expect(screen.getAllByLabelText("Container number")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("shows the API error and a retry", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: { "booking.view": "view" } });
      return json({ statusCode: 500, message: "Request failed" }, 500);
    });
    renderScreen("list");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("shows the stored actor on booking history", async () => {
    const actorUserId = "20000000-0000-4000-8000-000000000099";
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: { "booking.view": "view", "booking.update": "deny" } });
      if (url.includes("/history")) {
        return json({
          items: [{
            id: "history-1",
            fieldName: "status",
            previousValue: "draft",
            newValue: "cancelled",
            reason: "Customer withdrew",
            actorUserId,
            createdAt: "2026-12-06T14:00:00.000Z",
          }],
        });
      }
      return json(booking);
    });
    renderScreen("detail");
    expect(await screen.findByRole("columnheader", { name: "Actor" })).toBeTruthy();
    expect(screen.getByText(actorUserId)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit draft" })).toBeNull();
  });

  it("asks for a cancellation reason before confirming", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: { "booking.view": "manage", "booking.update": "manage" } });
      if (url.includes("/history")) return json({ items: [] });
      return json(booking);
    });
    renderScreen("detail");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel booking" }));
    const confirm = screen.getByRole("button", { name: "Confirm cancellation" });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Confirm cancellation. This does not release Spare Space.")).toBeTruthy();
  });
});
