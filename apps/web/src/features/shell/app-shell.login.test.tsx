import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePathname } from "next/navigation";
import { LoginScreen } from "@/features/auth/login-screen";
import { clearSession, readSession } from "@/features/auth/session-memory";
import { AppShell } from "./app-shell";

const navigation = vi.hoisted(() => {
  let path = "/";
  const listeners = new Set<() => void>();
  return {
    get path() {
      return path;
    },
    setPath(next: string) {
      path = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    replace: vi.fn(),
  };
});

vi.mock("next/navigation", () => {
  return {
    usePathname() {
      const [path, setPath] = useState(navigation.path);
      useEffect(() => navigation.subscribe(() => setPath(navigation.path)), []);
      return path;
    },
    useRouter: () => ({
      push: (href: string) => navigation.setPath(href),
      replace: (href: string) => {
        navigation.replace(href);
        navigation.setPath(href.split("?")[0] ?? href);
      },
    }),
  };
});

function Outlet() {
  const path = usePathname();
  if (path === "/login") {
    return <LoginScreen />;
  }
  return <p>Home dashboard</p>;
}

function renderApp(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppShell>
        <Outlet />
      </AppShell>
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

describe("login updates the mounted shell", () => {
  beforeEach(() => {
    navigation.replace.mockReset();
    navigation.setPath("/");
    clearSession();
    localStorage.clear();
    vi.stubGlobal("fetch", (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/auth/login")) {
        return json({ accessToken: "access", refreshToken: "refresh" });
      }
      if (url.includes("/auth/logout")) {
        return json({});
      }
      if (url.includes("/auth/session")) {
        return json({
          user: { id: "1", email: "superadmin@act.com", role: "SUPER_ADMIN", status: "active" },
          permissions: { "booking.view": "manage", "voyage.view": "manage" },
        });
      }
      return json({ message: "Not found" }, 404);
    });
  });

  afterEach(() => {
    cleanup();
    clearSession();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("starts signed out without the home dashboard or protected navigation", async () => {
    renderApp();
    expect(await screen.findByRole("heading", { name: "Sign in required" })).toBeTruthy();
    expect(screen.queryByText("Home dashboard")).toBeNull();
    expect(screen.queryByRole("link", { name: /Freight Booking/ })).toBeNull();
  });

  it("shows the home dashboard and navigation after login without reloading", async () => {
    navigation.setPath("/login");
    renderApp();
    fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "superadmin@act.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Home dashboard")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Freight Booking/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Cut-off/ })).toBeTruthy();
    expect(screen.getByText("SUPER_ADMIN")).toBeTruthy();
    expect(readSession()?.accessToken).toBe("access");
  });

  it("returns to the signed-out login page after logout", async () => {
    navigation.setPath("/login");
    renderApp();
    fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "superadmin@act.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Email Address")).toBeTruthy();
    expect(readSession()).toBeNull();
    expect(screen.queryByText("Home dashboard")).toBeNull();
  });

  it("leaves the shell signed out when login fails", async () => {
    vi.stubGlobal("fetch", () => json({ message: "Invalid email or password" }, 401));
    navigation.setPath("/login");
    renderApp();
    fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "superadmin@act.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(readSession()).toBeNull();
    navigation.setPath("/");
    expect(await screen.findByRole("heading", { name: "Sign in required" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Freight Booking/ })).toBeNull();
  });

  it("still redirects an expired session to login", async () => {
    vi.stubGlobal("fetch", (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/auth/session")) {
        return json({ message: "Unauthorized" }, 401);
      }
      return json({});
    });
    renderApp();
    const { saveSession } = await import("@/features/auth/session-memory");
    saveSession({ accessToken: "stale", refreshToken: "refresh" });
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login?reason=session-expired"));
    expect(readSession()).toBeNull();
    expect(screen.queryByText("Home dashboard")).toBeNull();
  });
});
