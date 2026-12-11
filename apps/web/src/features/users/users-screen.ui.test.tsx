import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { displayName, UsersScreen, type ManagedUser } from "./users-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const actorId = "10000000-0000-4000-8000-000000000010";
const otherSuperId = "10000000-0000-4000-8000-000000000011";
const memberId = "10000000-0000-4000-8000-000000000012";

const permissions = { "users.manage": "manage" as const };

const legacySuper: ManagedUser = {
  id: otherSuperId,
  firstName: null,
  lastName: null,
  nickname: null,
  email: "legacy@act.local",
  role: "SUPER_ADMIN",
  status: "active",
  version: 1,
  createdAt: "2026-12-10T02:00:00.000Z",
  updatedAt: "2026-12-10T02:00:00.000Z",
};

const member: ManagedUser = {
  id: memberId,
  firstName: "Ada",
  lastName: "Lovelace",
  nickname: "Addy",
  email: "ada@act.local",
  role: "CS",
  status: "active",
  version: 4,
  createdAt: "2026-12-10T03:00:00.000Z",
  updatedAt: "2026-12-10T04:00:00.000Z",
};

function renderScreen(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <UsersScreen />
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

function listBody(items: ManagedUser[] = [legacySuper, member], total = items.length): ListBody {
  return { items, page: 1, limit: 20, total };
}

type ListBody = { items: ManagedUser[]; page: number; limit: number; total: number };

describe("user management screen", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.spyOn(Storage.prototype, "setItem");
  });

  it("shows a placeholder for a legacy user and hides edit for another super admin", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ user: { id: actorId }, permissions });
      }
      return json(listBody());
    });
    renderScreen();
    expect(await screen.findByText("legacy@act.local")).toBeTruthy();
    expect(displayName(null, null)).toBe("—");
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("Addy")).toBeTruthy();
    const legacyRow = screen.getByText("legacy@act.local").closest("tr");
    expect(legacyRow).toBeTruthy();
    expect(within(legacyRow as HTMLElement).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("blocks create until required fields are present and then submits them once", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ user: { id: actorId }, permissions });
      if (init?.method === "POST") {
        bodies.push(JSON.parse(String(init.body)));
        return json({ ...member, email: "new@act.local" });
      }
      return json(listBody());
    });
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "Create user" }));
    const dialog = await screen.findByRole("dialog", { name: "Create user" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create user" }));
    expect(await screen.findByText("First name is required.")).toBeTruthy();
    expect(screen.getByText("Last name is required.")).toBeTruthy();
    expect(screen.getByText("Nickname is required.")).toBeTruthy();
    expect(screen.getByText("Email is required.")).toBeTruthy();
    expect(screen.getByText("Initial password is required.")).toBeTruthy();
    expect(bodies).toEqual([]);

    fireEvent.change(within(dialog).getByLabelText("First name"), { target: { value: " Grace " } });
    fireEvent.change(within(dialog).getByLabelText("Last name"), { target: { value: "Hopper" } });
    fireEvent.change(within(dialog).getByLabelText("Nickname"), { target: { value: "Amazing" } });
    fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "grace@act.local" } });
    fireEvent.change(within(dialog).getByLabelText("Initial password"), { target: { value: "temporary-secret" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Show password" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create user" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      firstName: "Grace",
      lastName: "Hopper",
      nickname: "Amazing",
      email: "grace@act.local",
      password: "temporary-secret",
      role: "CS",
    });
    expect(vi.mocked(Storage.prototype.setItem).mock.calls.join(" ")).not.toContain("temporary-secret");
  });

  it("shows duplicate-email and forbidden responses from the API", async () => {
    let status = 409;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ user: { id: actorId }, permissions });
      if (init?.method === "POST") return json({ statusCode: status, message: "Email already exists" }, status);
      return json(listBody());
    });
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "Create user" }));
    const dialog = await screen.findByRole("dialog");
    fillCreate(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Create user" }));
    expect(await screen.findByText("Email already exists.")).toBeTruthy();
    status = 403;
    fireEvent.click(within(dialog).getByRole("button", { name: "Create user" }));
    expect(await screen.findByText("You cannot change this user.")).toBeTruthy();
  });

  it("saves a profile before a role change and does not repeat a successful profile save", async () => {
    const calls: Array<{ method: string; url: string; body: unknown }> = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/auth/session")) return json({ user: { id: actorId }, permissions });
      if (init?.method === "PATCH") {
        calls.push({ method: "PATCH", url, body: JSON.parse(String(init.body)) });
        return json({ ...member, firstName: "Augusta", version: 5 });
      }
      if (init?.method === "PUT") {
        calls.push({ method: "PUT", url, body: JSON.parse(String(init.body)) });
        return json({ statusCode: 403, message: "Forbidden" }, 403);
      }
      return json(listBody());
    });
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit user" });
    fireEvent.change(within(dialog).getByLabelText("First name"), { target: { value: "Augusta" } });
    fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: "DOC" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/The profile was saved, but the role was not changed/)).toBeTruthy();
    expect(calls.map((call) => call.method)).toEqual(["PATCH", "PUT"]);
    expect(calls[1]?.body).toMatchObject({ role: "DOC", version: 5 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.filter((call) => call.method === "PUT")).toHaveLength(2));
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(1);
  });

  it("keeps search, role, status, and pagination on the user list request", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ user: { id: actorId }, permissions });
      urls.push(url);
      return json(listBody([member], 40));
    });
    renderScreen();
    expect(await screen.findByLabelText("Search email")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search email"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Role filter"), { target: { value: "CS" } });
    fireEvent.change(screen.getByLabelText("Status filter"), { target: { value: "active" } });
    await waitFor(() => expect(urls.some((url) => url.includes("email=Ada") && url.includes("role=CS") && url.includes("status=active") && url.includes("sort=email") && url.includes("order=asc"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(urls.some((url) => url.includes("page=2"))).toBe(true));
  });

  it("shows management controls for SUPER_ADMIN when users.manage is missing", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ user: { id: actorId, role: "SUPER_ADMIN" }, permissions: {} });
      }
      return json(listBody());
    });
    renderScreen();
    expect(await screen.findByRole("button", { name: "Create user" })).toBeTruthy();
    const legacyRow = (await screen.findByText("legacy@act.local")).closest("tr");
    expect(within(legacyRow as HTMLElement).queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("tells a user without users.manage that the screen is unavailable", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ user: { id: actorId }, permissions: {} });
      return json(listBody());
    });
    renderScreen();
    expect(await screen.findByText("You cannot manage users.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create user" })).toBeNull();
  });
});

function fillCreate(dialog: HTMLElement): void {
  fireEvent.change(within(dialog).getByLabelText("First name"), { target: { value: "Grace" } });
  fireEvent.change(within(dialog).getByLabelText("Last name"), { target: { value: "Hopper" } });
  fireEvent.change(within(dialog).getByLabelText("Nickname"), { target: { value: "Amazing" } });
  fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "grace@act.local" } });
  fireEvent.change(within(dialog).getByLabelText("Initial password"), { target: { value: "temporary-secret" } });
}
