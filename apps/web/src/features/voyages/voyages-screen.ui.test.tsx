import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VoyagesScreen } from "./voyages-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const voyageId = "10000000-0000-4000-8000-000000000091";
const eligibleVessel = {
  id: "10000000-0000-4000-8000-000000000092",
  code: "VS-LIVE",
  name: "Pacific Star",
  status: "active" as const,
  carrier: { id: "c1", code: "CR-LIVE", name: "Live Line", status: "active" as const },
};
const ineligibleVessel = {
  id: "10000000-0000-4000-8000-000000000093",
  code: "VS-OLD",
  name: "Old Star",
  status: "active" as const,
  carrier: { id: "c2", code: "CR-OLD", name: "Old Line", status: "inactive" as const },
};

const adminPermissions = {
  "voyage.view": "view",
  "voyage.create_update": "manage",
  "voyage_history.view": "view",
};

const voyage = {
  id: voyageId,
  voyageNumber: "012W",
  vessel: {
    ...eligibleVessel,
    status: "inactive" as const,
    carrier: { ...eligibleVessel.carrier, status: "inactive" as const },
  },
  etd: "2026-12-01T02:30:00.000Z",
  status: "active",
  version: 1,
  createdAt: "2026-12-03T02:00:00.000Z",
  updatedAt: "2026-12-03T02:00:00.000Z",
};

function renderScreen(mode: "list" | "create" | "detail"): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VoyagesScreen mode={mode} voyageId={mode === "detail" ? voyageId : undefined} />
    </QueryClientProvider>,
  );
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  }));
}

describe("voyage screens", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state and then an empty voyage list", async () => {
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/vessels")) return json({ items: [], page: 1, limit: 20, total: 0 });
      return pending;
    });
    renderScreen("list");
    expect(await screen.findByText("Loading voyages.")).toBeTruthy();
    release(await json({ items: [], page: 1, limit: 20, total: 0 }));
    expect(await screen.findByText("No voyages.")).toBeTruthy();
  });

  it("shows a list error and retries", async () => {
    let failed = true;
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/vessels")) return json({ items: [], page: 1, limit: 20, total: 0 });
      if (failed) return json({ message: "List failed" }, 500);
      return json({ items: [], page: 1, limit: 20, total: 0 });
    });
    renderScreen("list");
    expect(await screen.findByText("List failed")).toBeTruthy();
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No voyages.")).toBeTruthy();
  });

  it("offers only an active vessel whose carrier is active", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      expect(url).toContain("status=active");
      return json({ items: [eligibleVessel, ineligibleVessel], page: 1, limit: 20, total: 2 });
    });
    renderScreen("create");
    expect(await screen.findByRole("button", { name: /VS-LIVE · Pacific Star · CR-LIVE · Active/ })).toBeTruthy();
    expect(screen.queryByText(/VS-OLD/)).toBeNull();
  });

  it("shows an inactive parent and the Bangkok ETD", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) return json({ items: [] });
      return json(voyage);
    });
    renderScreen("detail");
    expect(await screen.findByText(/VS-LIVE · Pacific Star/)).toBeTruthy();
    expect(screen.getAllByText(/CR-LIVE · Live Line/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/2026-12-01 09:30/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Booking, Cut-off, and allocation counts are not available/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "I confirm inactivation" }));
    expect((screen.getByRole("button", { name: "Inactivate" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows history for an administrator", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (url.includes("/history")) {
        return json({
          items: [{
            id: "history-1",
            fieldName: "etd",
            previousValue: "2026-12-01T02:30:00.000Z",
            newValue: "2026-12-02T02:30:00.000Z",
            actorUserId: "admin-user",
            reason: "Revise ETD",
            createdAt: "2026-12-01T02:30:00.000Z",
          }],
        });
      }
      return json(voyage);
    });
    renderScreen("detail");
    expect(await screen.findByText(/etd: 2026-12-01 09:30 → 2026-12-02 09:30 · Revise ETD · admin-user · 2026-12-01 09:30/)).toBeTruthy();
  });

  it("hides history and edit actions from DOC", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({
          permissions: {
            "voyage.view": "view",
            "voyage.create_update": "deny",
            "voyage_history.view": "deny",
          },
        });
      }
      return json(voyage);
    });
    renderScreen("detail");
    expect(await screen.findByText("012W")).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
    expect(screen.queryByText("Edit voyage")).toBeNull();
    expect(screen.queryByText("Inactivate")).toBeNull();
    expect(screen.queryByText("Replace voyage allocations")).toBeNull();
  });

  it("shows replacement when voyage and spare-space manage are both granted", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ permissions: { ...adminPermissions, "spare_space.update": "manage" } });
      }
      if (url.includes("/history")) return json({ items: [] });
      if (url.includes("limit=100")) {
        return json({
          items: [voyage, { ...voyage, id: "10000000-0000-4000-8000-000000000099", voyageNumber: "099W" }],
          page: 1,
          total: 2,
        });
      }
      return json(voyage);
    });
    renderScreen("detail");
    expect(await screen.findByText("Replace voyage allocations")).toBeTruthy();
    expect(screen.getByText(/moves every allocation on this voyage/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Replace allocations" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps seconds and fractional seconds when another field is edited", async () => {
    const precise = "2026-12-01T02:30:45.123Z";
    const bodies = stubVoyageSave({ ...voyage, etd: precise });
    renderScreen("detail");
    fireEvent.change(await requiredField(() => screen.findByLabelText(/Voyage Number/)), { target: { value: "013W" } });
    fireEvent.change(reasonField(), { target: { value: "Rename" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = await savedBody(bodies);
    expect(saved.voyageNumber).toBe("013W");
    expect(saved).not.toHaveProperty("etd");
  });

  it("omits ETD when the form is saved without changing it", async () => {
    const precise = "2026-12-01T02:30:45.123Z";
    const bodies = stubVoyageSave({ ...voyage, etd: precise });
    renderScreen("detail");
    await screen.findByLabelText(/Voyage Number/);
    fireEvent.change(reasonField(), { target: { value: "Note" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = await savedBody(bodies);
    expect(saved.voyageNumber).toBe("012W");
    expect(saved).not.toHaveProperty("etd");
  });

  it("sends a new UTC instant when ETD is changed", async () => {
    const bodies = stubVoyageSave(voyage);
    renderScreen("detail");
    fireEvent.change(await requiredField(() => screen.findByLabelText("ETD (Asia/Bangkok) (optional)")), { target: { value: "2026-12-02T10:15" } });
    fireEvent.change(reasonField(), { target: { value: "Revise ETD" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = await savedBody(bodies);
    expect(saved.etd).toBe("2026-12-02T03:15:00.000Z");
  });

  it("sends an explicit null when ETD is cleared", async () => {
    const bodies = stubVoyageSave(voyage);
    renderScreen("detail");
    fireEvent.click(await requiredField(() => screen.findByRole("checkbox", { name: "Clear ETD" })));
    fireEvent.change(reasonField(), { target: { value: "Clear ETD" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = await savedBody(bodies);
    expect(saved.etd).toBeNull();
  });

  it("omits ETD on create when the field is left empty", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      return json({ items: [eligibleVessel], page: 1, limit: 20, total: 1 });
    });
    renderScreen("create");
    fireEvent.change(await requiredField(() => screen.findByLabelText(/Voyage Number/)), { target: { value: "014W" } });
    fireEvent.click(await requiredField(() => screen.findByRole("button", { name: /VS-LIVE/ })));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await vi.waitFor(() => expect(bodies.length).toBeGreaterThan(0));
    expect(bodies[0]).not.toHaveProperty("etd");
  });
});

async function requiredField(finder: () => Promise<HTMLElement | undefined | null>): Promise<HTMLElement> {
  const field = await finder();
  if (!field) {
    throw new Error("Field missing");
  }
  return field;
}

function reasonField(): HTMLElement {
  const field = screen.getAllByLabelText(/Reason/)[0];
  if (!field) {
    throw new Error("Reason field missing");
  }
  return field;
}

function stubVoyageSave(record: typeof voyage): unknown[] {
  const bodies: unknown[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url.includes("/auth/session")) return json({ permissions: adminPermissions });
    if (url.includes("/history")) return json({ items: [] });
    if (init?.body) bodies.push(JSON.parse(String(init.body)));
    return json(record);
  });
  return bodies;
}

async function savedBody(bodies: unknown[]): Promise<Record<string, unknown>> {
  await vi.waitFor(() => expect(bodies.length).toBeGreaterThan(0));
  return bodies[0] as Record<string, unknown>;
}
