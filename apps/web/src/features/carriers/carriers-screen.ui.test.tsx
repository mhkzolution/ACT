import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CarriersScreen } from "./carriers-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const carrierId = "10000000-0000-4000-8000-000000000077";

const adminPermissions = {
  "carrier.view": "view",
  "carrier.create_update": "manage",
  "carrier_history.view": "view",
};

const carrier = {
  id: carrierId,
  code: "CR-000001",
  name: "Ocean Line",
  scac: "OCLN",
  contactName: "Ada",
  email: "ada@act.local",
  phone: "+6621234567",
  address: "Bangkok",
  status: "active",
  version: 1,
  createdAt: "2026-12-03T02:00:00.000Z",
  updatedAt: "2026-12-03T02:00:00.000Z",
};

function renderScreen(mode: "list" | "detail"): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CarriersScreen mode={mode} carrierId={mode === "detail" ? carrierId : undefined} />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  }));
}

describe("carrier screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state and then an empty carrier list", async () => {
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      return pending;
    });
    renderScreen("list");
    expect(await screen.findByText("Loading carriers.")).toBeTruthy();
    release(await json({ items: [], page: 1, limit: 20, total: 0 }));
    expect(await screen.findByText("No carriers.")).toBeTruthy();
  });

  it("shows a list error and retries", async () => {
    let failed = true;
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (failed) return json({ message: "List failed" }, 500);
      return json({ items: [], page: 1, limit: 20, total: 0 });
    });
    renderScreen("list");
    expect(await screen.findByText("List failed")).toBeTruthy();
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No carriers.")).toBeTruthy();
  });

  it("shows the vessel count and keeps inactivation disabled until the user confirms", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/inactivation-preview")) return json({ vesselCount: 2 });
      return json(carrier);
    });
    renderScreen("detail");
    expect(await screen.findByText(/2 vessels reference this carrier/)).toBeTruthy();
    expect(screen.getByText(/includes active and inactive vessels/)).toBeTruthy();
    expect(screen.getByText(/Voyage counting is not available/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows history for an administrator and hides it from CS", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/inactivation-preview")) return json({ vesselCount: 0 });
      if (url.includes("/history")) {
        return json({
          items: [{
            id: "history-1",
            fieldName: "name",
            previousValue: "Ocean Line",
            newValue: "Ocean Line Ltd",
            actorUserId: "admin-user",
            reason: "Rename",
            createdAt: "2026-12-01T02:30:00.000Z",
          }],
        });
      }
      return json(carrier);
    });
    renderScreen("detail");
    expect(await screen.findByText(/name: Ocean Line → Ocean Line Ltd · Rename · admin-user · 2026-12-01 09:30/)).toBeTruthy();
  });

  it("hides history and edit actions from DOC", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({
          permissions: {
            "carrier.view": "view",
            "carrier.create_update": "deny",
            "carrier_history.view": "deny",
          },
        });
      }
      return json(carrier);
    });
    renderScreen("detail");
    expect(await screen.findByText("Ocean Line")).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
    expect(screen.queryByText("Edit carrier")).toBeNull();
    expect(screen.queryByText("Inactivate")).toBeNull();
  });
});
