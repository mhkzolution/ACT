import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DestinationsScreen } from "./destinations-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const destinationId = "10000000-0000-4000-8000-000000000099";

const adminPermissions = {
  "destination.view": "view",
  "destination.create_update": "manage",
  "destination.code_update": "manage",
  "destination_history.view": "view",
};

const destination = {
  id: destinationId,
  code: "DST-000010",
  name: "Bangkok",
  country: "TH",
  portCode: "THBKK",
  portName: "Bangkok Port",
  status: "active",
  version: 1,
  createdAt: "2026-12-03T02:00:00.000Z",
  updatedAt: "2026-12-03T02:00:00.000Z",
};

function renderScreen(mode: "list" | "detail"): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <DestinationsScreen
        mode={mode}
        destinationId={mode === "detail" ? destinationId : undefined}
      />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

describe("destination screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state and then an empty destination list", async () => {
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: adminPermissions });
      }
      return pending;
    });
    renderScreen("list");
    expect(await screen.findByText("Loading destinations.")).toBeTruthy();
    release(await json({ items: [], page: 1, limit: 20, total: 0 }));
    expect(await screen.findByText("No destinations.")).toBeTruthy();
  });

  it("shows the remaining-code warning to an administrator", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: adminPermissions });
      }
      return json({
        items: [destination],
        page: 1,
        limit: 20,
        total: 1,
        codeCapacityWarning: { remaining: 999 },
      });
    });
    renderScreen("list");
    expect(
      await screen.findByText("Fewer than 1,000 destination codes remain. 999 codes are still available."),
    ).toBeTruthy();
  });

  it("does not show the remaining-code warning to CS", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({
          permissions: {
            "destination.view": "view",
            "destination.create_update": "manage",
            "destination.code_update": "deny",
            "destination_history.view": "deny",
          },
        });
      }
      return json({
        items: [destination],
        page: 1,
        limit: 20,
        total: 1,
        codeCapacityWarning: { remaining: 12 },
      });
    });
    renderScreen("list");
    expect(await screen.findByText("Bangkok")).toBeTruthy();
    expect(screen.queryByText(/destination codes remain/)).toBeNull();
  });

  it("shows a list error and retries", async () => {
    let failed = true;
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: adminPermissions });
      }
      if (failed) {
        return json({ message: "List failed" }, 500);
      }
      return json({ items: [], page: 1, limit: 20, total: 0 });
    });
    renderScreen("list");
    expect(await screen.findByText("List failed")).toBeTruthy();
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No destinations.")).toBeTruthy();
  });

  it("keeps inactivation confirmation disabled until the reference count loads", async () => {
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (url: string) => detailFetch(url, { preview: pending }));
    renderScreen("detail");
    expect(await screen.findByText("Loading Monthly Pool reference count.")).toBeTruthy();
    expect(screen.queryByText(/use this destination/)).toBeNull();
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(true);
    release(await json({ monthlyPoolCount: 2 }));
    expect(await screen.findByText(/2 Monthly Pool references use this destination/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows a preview error, blocks confirmation, and retries", async () => {
    let failed = true;
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("inactivation-preview")) {
        return failed ? json({ message: "Preview failed" }, 500) : json({ monthlyPoolCount: 1 });
      }
      return detailFetch(url, { preview: json({ monthlyPoolCount: 0 }) });
    });
    renderScreen("detail");
    expect(await screen.findByText("Reference count is unavailable.")).toBeTruthy();
    expect(screen.queryByText(/0 Monthly Pool/)).toBeNull();
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(true);
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/1 Monthly Pool reference uses this destination/)).toBeTruthy();
  });

  it("does not describe a failed pool request as an empty list", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("monthly-pool-references")) {
        return json({ message: "Pool request failed" }, 500);
      }
      return detailFetch(url, { preview: json({ monthlyPoolCount: 0 }) });
    });
    renderScreen("detail");
    expect(await screen.findByText("Pool request failed")).toBeTruthy();
    expect(screen.queryByText("No monthly pool references.")).toBeNull();
  });

  it("shows an empty pool result only after a successful request", async () => {
    vi.stubGlobal("fetch", (url: string) => detailFetch(url, {
      preview: json({ monthlyPoolCount: 0 }),
      pools: json({ items: [] }),
    }));
    renderScreen("detail");
    expect(await screen.findByText("No monthly pool references.")).toBeTruthy();
  });

  it("shows history actor and timestamp for an authorized role", async () => {
    vi.stubGlobal("fetch", (url: string) => detailFetch(url, {
      preview: json({ monthlyPoolCount: 0 }),
      history: json({
        items: [
          {
            id: "history-1",
            fieldName: "name",
            previousValue: "Bangkok",
            newValue: "Bangkok Port City",
            actorUserId: "admin-user",
            reason: "Rename",
            createdAt: "2026-12-01T02:30:00.000Z",
          },
        ],
      }),
    }));
    renderScreen("detail");
    expect(await screen.findByText(/name: Bangkok → Bangkok Port City · Rename · admin-user · 2026-12-01 09:30/)).toBeTruthy();
  });

  it("hides history and code editing from CS", async () => {
    vi.stubGlobal("fetch", (url: string) => detailFetch(url, {
      preview: json({ monthlyPoolCount: 0 }),
      permissions: {
        "destination.view": "view",
        "destination.create_update": "manage",
        "destination.code_update": "deny",
        "destination_history.view": "deny",
      },
    }));
    renderScreen("detail");
    expect(await screen.findByText("Edit destination")).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
    expect(screen.queryByText("Edit destination code")).toBeNull();
  });

  it("shows history for SUPER_ADMIN when destination_history.view is deny", async () => {
    vi.stubGlobal("fetch", (url: string) => detailFetch(url, {
      preview: json({ monthlyPoolCount: 0 }),
      role: "SUPER_ADMIN",
      permissions: { "destination_history.view": "deny", "destination.code_update": "deny" },
    }));
    renderScreen("detail");
    expect(await screen.findByText("History")).toBeTruthy();
    expect(screen.getByText("Edit destination code")).toBeTruthy();
  });
});

function detailFetch(
  url: string,
  options: {
    preview?: Promise<Response>;
    pools?: Promise<Response>;
    history?: Promise<Response>;
    permissions?: Record<string, string>;
    role?: string;
  },
): Promise<Response> {
  if (url.includes("/auth/session")) {
    return json({
      user: options.role ? { role: options.role } : undefined,
      permissions: options.permissions ?? adminPermissions,
    });
  }
  if (url.includes("inactivation-preview")) {
    return options.preview ?? json({ monthlyPoolCount: 0 });
  }
  if (url.includes("monthly-pool-references")) {
    return options.pools ?? json({ items: [] });
  }
  if (url.includes("/history")) {
    return options.history ?? json({ items: [] });
  }
  if (url.includes(`/destinations/${destinationId}`)) {
    return json(destination);
  }
  return json({ message: "Not found" }, 404);
}
