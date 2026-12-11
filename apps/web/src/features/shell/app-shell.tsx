"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, LogIn, LogOut, Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ActLogo } from "@/components/brand/act-logo";
import { publicApiBaseUrl } from "@/config/public-env";
import { clearSession, readSession, subscribeSession } from "@/features/auth/session-memory";
import { DemoNotice } from "@/features/demo/demo-notice";
import { NavIcon } from "./nav-icons";
import { breadcrumbs, navigationFor, type PermissionEffect } from "./navigation";

type SessionUser = {
  id: string;
  email: string;
  role: string;
  status: string;
};

type SessionResponse = {
  user: SessionUser;
  permissions: Record<string, PermissionEffect>;
};

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    function syncSession(): void {
      try {
        const session = readSession();
        setToken(session?.accessToken ?? null);
        setRefreshToken(session?.refreshToken ?? null);
      } catch {
        setToken(null);
        setRefreshToken(null);
      }
      setSessionReady(true);
    }
    syncSession();
    return subscribeSession(syncSession);
  }, []);

  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token) && pathname !== "/login",
    retry: false,
    queryFn: () => loadSession(token),
  });

  const waiting = Boolean(token) && session.isLoading;
  const signedIn = Boolean(token) && session.isSuccess;
  const sessionStatus = session.error instanceof SessionRequestError ? session.error.status : null;
  const expired = Boolean(token) && session.isError && sessionStatus === 401;

  useEffect(() => {
    if (!expired || pathname === "/login") {
      return;
    }
    clearSession();
    setToken(null);
    setRefreshToken(null);
    router.replace("/login?reason=session-expired");
  }, [expired, pathname, router]);

  if (pathname === "/login") {
    return <>{children}</>;
  }

  const groups = signedIn ? navigationFor(session.data?.permissions ?? {}, session.data?.user.role) : [];
  const crumbs = breadcrumbs(pathname);

  async function signOut(): Promise<void> {
    if (refreshToken) {
      await fetch(`${publicApiBaseUrl()}/api/v1/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => undefined);
    }
    clearSession();
    setToken(null);
    setRefreshToken(null);
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-white text-act-ink">
      <header className="flex items-center justify-between gap-3 border-b border-act-line bg-white px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            className="icon-button md:hidden"
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            aria-label="Menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Menu aria-hidden="true" size={18} strokeWidth={1.75} />
            <span className="sr-only">Menu</span>
          </button>
          <button
            type="button"
            className="icon-button hidden md:inline-flex"
            aria-pressed={collapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" size={18} strokeWidth={1.75} /> : <PanelLeftClose aria-hidden="true" size={18} strokeWidth={1.75} />}
          </button>
          <Link href="/" aria-label="American Commercial Transport" className="min-w-0">
            <ActLogo />
          </Link>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {waiting ? <span className="muted">Loading</span> : signedIn ? (
            <>
              <span>{session.data?.user.role}</span>
              <button type="button" onClick={() => void signOut()}>
                <LogOut aria-hidden="true" size={16} strokeWidth={1.75} />
                Sign out
              </button>
            </>
          ) : (
            <Link href="/login" className="shrink-0 whitespace-nowrap">
              Sign in
            </Link>
          )}
        </div>
      </header>
      <div className={collapsed ? "md:grid md:grid-cols-[4.5rem_minmax(0,1fr)]" : "md:grid md:grid-cols-[16.5rem_minmax(0,1fr)]"}>
        <nav
          id="primary-navigation"
          aria-label="Primary"
          data-collapsed={collapsed ? "true" : "false"}
          className={`${menuOpen ? "flex" : "hidden"} md:flex min-h-0 flex-col gap-4 border-act-line bg-white px-2 py-3 md:border-r ${menuOpen ? "border-b md:border-b-0" : ""}`}
        >
          {waiting ? (
            <p className="muted px-2 text-sm">Loading navigation.</p>
          ) : groups.length === 0 ? (
            <p className={`muted px-2 text-sm ${collapsed ? "md:sr-only" : ""}`}>Sign in to open ACT.</p>
          ) : (
            groups.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                <p className={`px-2 text-xs font-medium uppercase tracking-wide text-act-muted ${collapsed ? "md:sr-only" : ""}`}>{group.label}</p>
                {group.items.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const tip = item.note ? `${item.label}. ${item.note}` : item.label;
                  return (
                    <Link
                      key={`${item.href}-${item.label}`}
                      href={item.href}
                      title={tip}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2 border-l-2 px-2 py-1.5 text-sm no-underline ${active ? "border-act-blue font-medium text-act-blue" : "border-transparent text-act-ink"}`}
                    >
                      <NavIcon href={item.href} label={item.label} />
                      <span className={collapsed ? "md:sr-only" : ""}>
                        {item.label}
                        {item.note ? <span className="mt-0.5 block text-xs font-normal text-act-muted">{item.note}</span> : null}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ))
          )}
        </nav>
        <div className="min-w-0 bg-white">
          {signedIn ? (
            <>
              <DemoNotice />
              <nav aria-label="Breadcrumb" className="border-b border-act-line px-4 py-2 text-sm">
                <ol className="flex flex-wrap items-center gap-1.5">
                  {crumbs.map((crumb, index) => (
                    <li key={crumb.href} className="flex items-center gap-1.5">
                      {index > 0 ? <ChevronRight aria-hidden="true" size={14} strokeWidth={1.75} className="text-act-muted" /> : null}
                      {index === crumbs.length - 1 ? (
                        <span>{crumb.label}</span>
                      ) : (
                        <Link href={crumb.href} className="text-act-blue">
                          {crumb.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ol>
              </nav>
              {children}
            </>
          ) : (
            <SignedOutContent pending={!sessionReady || waiting || expired} unavailable={session.isError && !expired} />
          )}
        </div>
      </div>
    </div>
  );
}

function SignedOutContent({ pending, unavailable }: { pending: boolean; unavailable: boolean }) {
  if (pending) {
    return (
      <main className="page-frame">
        <p className="muted text-sm">Loading</p>
      </main>
    );
  }
  return (
    <main className="page-frame">
      <h1>{unavailable ? "Unable to confirm your session" : "Sign in required"}</h1>
      <p className="max-w-xl text-sm">Sign in to open ACT.</p>
      <Link href="/login" className="btn-primary w-fit">
        <LogIn aria-hidden="true" size={16} strokeWidth={1.75} />
        Sign in
      </Link>
    </main>
  );
}

class SessionRequestError extends Error {
  constructor(readonly status: number) {
    super(status === 401 ? "Unauthorized" : "Session unavailable");
  }
}

async function loadSession(token: string | null): Promise<SessionResponse> {
  const response = await fetch(`${publicApiBaseUrl()}/api/v1/auth/session`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new SessionRequestError(response.status);
  }
  return response.json() as Promise<SessionResponse>;
}
