import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VesselsScreen } from "./vessels-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const vesselId = "10000000-0000-4000-8000-000000000088";
const activeCarrier = {
  id: "10000000-0000-4000-8000-000000000081",
  code: "CR-ACTIVE",
  name: "Active Line",
  status: "active" as const,
};
const inactiveCarrier = {
  id: "10000000-0000-4000-8000-000000000082",
  code: "CR-OLD",
  name: "Old Line",
  status: "inactive" as const,
};

const adminPermissions = {
  "vessel.view": "view",
  "vessel.create_update": "manage",
  "vessel_history.view": "view",
};

const vessel = {
  id: vesselId,
  code: "VS-000001",
  name: "Pacific Star",
  carrier: inactiveCarrier,
  status: "active",
  version: 1,
  createdAt: "2026-12-03T02:00:00.000Z",
  updatedAt: "2026-12-03T02:00:00.000Z",
};

function renderScreen(mode: "list" | "create" | "detail"): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VesselsScreen mode={mode} vesselId={mode === "detail" ? vesselId : undefined} />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  }));
}

describe("vessel screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state and then an empty vessel list", async () => {
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/carriers")) return json({ items: [], page: 1, limit: 20, total: 0 });
      return pending;
    });
    renderScreen("list");
    expect(await screen.findByText("Loading vessels.")).toBeTruthy();
    release(await json({ items: [], page: 1, limit: 20, total: 0 }));
    expect(await screen.findByText("No vessels.")).toBeTruthy();
  });

  it("shows a list error and retries", async () => {
    let failed = true;
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/carriers")) return json({ items: [], page: 1, limit: 20, total: 0 });
      if (failed) return json({ message: "List failed" }, 500);
      return json({ items: [], page: 1, limit: 20, total: 0 });
    });
    renderScreen("list");
    expect(await screen.findByText("List failed")).toBeTruthy();
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No vessels.")).toBeTruthy();
  });

  it("offers only active carriers when creating a vessel", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      expect(url).toContain("status=active");
      return json({ items: [activeCarrier], page: 1, limit: 20, total: 1 });
    });
    renderScreen("create");
    expect(await screen.findByRole("button", { name: /CR-ACTIVE · Active Line · Active/ })).toBeTruthy();
    expect(screen.queryByText(/CR-OLD/)).toBeNull();
  });

  it("shows an inactive carrier on an existing vessel and requires confirmation", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("/inactivation-preview")) return json({ voyageCount: 2 });
      return json(vessel);
    });
    renderScreen("detail");
    expect(await screen.findByText(/CR-OLD · Old Line/)).toBeTruthy();
    expect(await screen.findByText(/2 voyages reference this vessel/)).toBeTruthy();
    expect(screen.getByText(/includes active and inactive voyages/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows history for an administrator", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/inactivation-preview")) return json({ voyageCount: 0 });
      if (url.includes("/history")) {
        return json({
          items: [{
            id: "history-1",
            fieldName: "code",
            previousValue: "VS-1",
            newValue: "VS-2",
            actorUserId: "admin-user",
            reason: "Renumber",
            createdAt: "2026-12-01T02:30:00.000Z",
          }],
        });
      }
      return json(vessel);
    });
    renderScreen("detail");
    expect(await screen.findByText(/code: VS-1 → VS-2 · Renumber · admin-user · 2026-12-01 09:30/)).toBeTruthy();
  });

  it("hides history and edit actions from DOC", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({
          permissions: {
            "vessel.view": "view",
            "vessel.create_update": "deny",
            "vessel_history.view": "deny",
          },
        });
      }
      return json(vessel);
    });
    renderScreen("detail");
    expect(await screen.findByText("Pacific Star")).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
    expect(screen.queryByText("Edit vessel")).toBeNull();
    expect(screen.queryByText("Inactivate")).toBeNull();
  });
});
