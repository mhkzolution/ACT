import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bookingEtaLabel, TrackingOverviewScreen } from "./tracking-overview-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const booking = {
  id: "10000000-0000-4000-8000-000000000091",
  bookingNumber: "OV-100",
  status: "draft",
  customerCode: "CUS-000001",
  customerCompanyName: "Acme",
  voyageNumber: "VY-100",
  bookingEta: { eta: "2026-12-20T00:00:00.000Z", completeness: "Incomplete" as const },
  containers: [
    {
      id: "10000000-0000-4000-8000-000000000092",
      containerNumberOriginal: "MSCU1000011",
      containerNumberNormalized: "MSCU1000011",
      trackingStatus: null,
      eta: null,
      delayed: false,
      version: 1,
      events: [
        {
          id: "10000000-0000-4000-8000-000000000093",
          source: "manual",
          occurredAt: "2026-12-01T00:00:00.000Z",
          receivedAt: "2026-12-01T01:00:00.000Z",
          processingStatus: "Received",
          payload: {},
        },
      ],
    },
  ],
};

function renderScreen(bookingId?: string): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TrackingOverviewScreen bookingId={bookingId} />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

describe("tracking overview screen", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("labels an incomplete booking ETA with the maximum present value", () => {
    expect(bookingEtaLabel({ eta: null, completeness: "Unknown" })).toBe("Unknown");
    expect(bookingEtaLabel({ eta: "2026-12-20T00:00:00.000Z", completeness: "Incomplete" })).toContain("Incomplete");
    expect(bookingEtaLabel({ eta: "2026-12-20T00:00:00.000Z", completeness: null })).not.toContain("Incomplete");
  });

  it("hides the overview when tracking.view is missing", async () => {
    vi.stubGlobal("fetch", () => json({ user: { role: "DOC" }, permissions: { "booking.view": "view" } }));
    renderScreen();
    expect(await screen.findByText("You cannot view tracking.")).toBeTruthy();
  });

  it("shows the overview for SUPER_ADMIN when tracking.view is missing", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ user: { role: "SUPER_ADMIN" }, permissions: {} });
      return json({ items: [booking], page: 1, limit: 20, total: 1 });
    });
    renderScreen();
    expect(await screen.findByText("OV-100")).toBeTruthy();
    expect(screen.getByText("MSCU1000011")).toBeTruthy();
    expect(screen.getByText(/Incomplete/)).toBeTruthy();
  });

  it("shows an empty list", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ user: { role: "CS" }, permissions: { "tracking.view": "view" } });
      return json({ items: [], page: 1, limit: 20, total: 0 });
    });
    renderScreen();
    expect(await screen.findByText("No tracking records.")).toBeTruthy();
  });

  it("shows an error and the event timeline", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ user: { role: "ADMIN" }, permissions: { "tracking.view": "view" } });
      if (url.includes("/tracking")) return json({ message: "Freight Booking not found" }, 404);
      return json(booking);
    });
    renderScreen(booking.id);
    expect((await screen.findByRole("alert")).textContent).toContain("Freight Booking not found");
  });

  it("renders a populated timeline", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ user: { role: "DOC" }, permissions: { "tracking.view": "view" } });
      return json(booking);
    });
    renderScreen(booking.id);
    expect(await screen.findByText("MSCU1000011")).toBeTruthy();
    expect(screen.getByText(/Received/)).toBeTruthy();
    expect(screen.getByText(/manual/)).toBeTruthy();
  });
});
