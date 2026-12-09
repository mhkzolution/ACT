import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./app-shell";

const pathname = vi.hoisted(() => ({ current: "/" }));
const replace = vi.hoisted(() => vi.fn());
const readSession = vi.hoisted(() =>
  vi.fn((): { accessToken: string; refreshToken: string } | null => ({
    accessToken: "token",
    refreshToken: "refresh",
  })),
);
const clearSession = vi.hoisted(() => vi.fn());
const subscribeSession = vi.hoisted(() => vi.fn(() => () => {}));

vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  useRouter: () => ({ push: vi.fn(), replace }),
}));

vi.mock("@/features/auth/session-memory", () => ({
  readSession,
  clearSession,
  subscribeSession,
}));

const docPermissions = {
  "customer.view": "view",
  "shipper.view": "view",
  "consignee.view": "view",
  "contact.view": "view",
  "destination.view": "view",
  "carrier.view": "view",
  "vessel.view": "view",
  "voyage.view": "view",
  "booking.view": "view",
  "booking.update": "deny",
  "spare_space.view": "view",
  "spare_space.update": "deny",
  "destination.create_update": "deny",
  "cutoff.create": "manage",
};

function renderShell(): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <AppShell>
        <p>Existing page</p>
      </AppShell>
    </QueryClientProvider>,
  );
}

// The shell stays on "Loading navigation" until the session query resolves.
// A full parallel run can leave that query in flight past Testing Library's 1000ms default.
const sessionSettled = { timeout: 5_000 };

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

describe("application shell", () => {
  beforeEach(() => {
    pathname.current = "/";
    replace.mockReset();
    clearSession.mockReset();
    readSession.mockReset();
    readSession.mockReturnValue({ accessToken: "token", refreshToken: "refresh" });
    vi.unstubAllGlobals();
  });

  it("renders authenticated navigation and the existing page", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      expect(url).not.toContain("/freight-bookings");
      expect(url).not.toContain("/cut-offs");
      if (url.includes("/auth/session")) {
        return json({ user: { id: "1", email: "cs@act.local", role: "CS", status: "active" }, permissions: { ...docPermissions, "booking.view": "manage", "booking.update": "manage" } });
      }
      return json({ statusCode: 404, message: "Not found" }, 404);
    });
    renderShell();
    expect(await screen.findByRole("link", { name: /Freight Booking/ }, { timeout: 12_000 })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Cut-off/ })).toBeTruthy();
    expect(screen.getByText("Existing page")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toContain("Home");
    expect(screen.getAllByRole("img", { name: "American Commercial Transport" }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("navigation", { name: "Primary" }).getAttribute("data-collapsed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(screen.getByRole("navigation", { name: "Primary" }).getAttribute("data-collapsed")).toBe("false");
  }, 15_000);

  it("hides write links from DOC", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({
          user: { id: "2", email: "doc@act.local", role: "DOC", status: "active" },
          permissions: docPermissions,
        });
      }
      return json({}, 404);
    });
    renderShell();
    expect(await screen.findByRole("link", { name: "Monthly pools" }, sessionSettled)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "New actual booking" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Create destination" })).toBeNull();
    expect(screen.getByText("DOC")).toBeTruthy();
  });

  it("does not show the shell on the sign-in route", () => {
    pathname.current = "/login";
    renderShell();
    expect(screen.getByText("Existing page")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
  });

  it("opens the navigation on a narrow screen", async () => {
    readSession.mockReturnValue(null);
    renderShell();
    const nav = await screen.findByRole("navigation", { name: "Primary" });
    expect(nav.className).toContain("hidden");
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(nav.className).not.toContain("hidden");
    expect(await screen.findByRole("heading", { name: "Sign in required" }, sessionSettled)).toBeTruthy();
    expect(within(nav).getByText("Sign in to open ACT.")).toBeTruthy();
    expect(screen.queryByText("Existing page")).toBeNull();
    expect(screen.queryByRole("link", { name: /Freight Booking/ })).toBeNull();
  });

  it("sends an expired session to the login page", async () => {
    vi.stubGlobal("fetch", () => json({ statusCode: 401, message: "Unauthorized" }, 401));
    renderShell();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login?reason=session-expired"), sessionSettled);
    expect(clearSession).toHaveBeenCalled();
    expect(screen.queryByText("Existing page")).toBeNull();
  });
});
