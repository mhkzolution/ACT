import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginScreen } from "./login-screen";
import { REMEMBERED_EMAIL_KEY } from "./login";
import { clearSession, readSession } from "./session-memory";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

describe("LoginScreen", () => {
  beforeEach(() => {
    push.mockReset();
    clearSession();
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    cleanup();
    clearSession();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("requires email and password before calling the API", () => {
    render(<LoginScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Email is required.")).toBeTruthy();
    expect(screen.getByText("Password is required.")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows invalid credentials and does not store a session", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(401, { message: "Invalid email or password" }));
    render(<LoginScreen />);
    fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "person@act.local" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await alertText()).toBe("Invalid email or password. Please try again.");
    expect(readSession()).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("shows a network failure", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("offline"));
    render(<LoginScreen />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await alertText()).toBe("Unable to connect to ACT server. Please try again.");
  });

  it("shows too many requests with Retry-After", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse(429, { message: "Too many requests" }, { "Retry-After": "8" }),
    );
    render(<LoginScreen />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await alertText()).toBe("Too many requests. Try again in 8 seconds.");
  });

  it("shows service unavailable", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(503, { message: "Service unavailable" }));
    render(<LoginScreen />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await alertText()).toBe("Service unavailable");
  });

  it("disables the form while signing in and keeps the session in memory without the password", async () => {
    let resolveFetch: (response: Response) => void = () => undefined;
    vi.mocked(fetch).mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );
    render(<LoginScreen />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const pending = await screen.findByRole("button", { name: "Sign in" });
    expect((pending as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Signing in");
    expect((screen.getByLabelText("Email Address") as HTMLInputElement).disabled).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    resolveFetch(jsonResponse(200, { accessToken: "access", refreshToken: "refresh" }));
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(readSession()).toEqual({ accessToken: "access", refreshToken: "refresh" });
    expect(push).toHaveBeenCalledWith("/");
    expect(JSON.stringify(localStorage)).not.toContain("secret");
    expect(localStorage.getItem("act.session")).toBeNull();
    expect(document.cookie).toBe("");
  });

  it("shows a session-expired message from the login address", async () => {
    window.history.replaceState({}, "", "/login?reason=session-expired");
    try {
      render(<LoginScreen />);
      expect(await screen.findByText("Your session has expired. Sign in again.")).toBeTruthy();
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });

  it("shows the login fields without the system title", () => {
    render(<LoginScreen />);
    expect(screen.queryByRole("heading", { name: "ACT Internal System" })).toBeNull();
    expect(screen.queryByText("Employee Sign In")).toBeNull();
    expect(screen.queryByText("American Commercial Transport (Thailand)")).toBeNull();
    expect((screen.getByLabelText("Email Address") as HTMLInputElement).placeholder).toBe(
      "Enter your company email",
    );
    expect((screen.getByLabelText("Password") as HTMLInputElement).placeholder).toBe(
      "Enter your password",
    );
  });

  it("rejects an invalid email before calling the API", () => {
    render(<LoginScreen />);
    fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "not-an-email" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("remembers the email and does not store the password", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { accessToken: "access", refreshToken: "refresh" }));
    render(<LoginScreen />);
    fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "person@act.local" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Remember me" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(localStorage.getItem(REMEMBERED_EMAIL_KEY)).toBe("person@act.local"));
    expect(JSON.stringify(localStorage)).not.toContain("secret");
    expect(readSession()?.accessToken).toBe("access");
  });

  it("restores a remembered email and leaves the password empty", async () => {
    localStorage.setItem(REMEMBERED_EMAIL_KEY, "person@act.local");
    render(<LoginScreen />);
    const email = await screen.findByLabelText("Email Address");
    expect((email as HTMLInputElement).value).toBe("person@act.local");
    expect((screen.getByRole("checkbox", { name: "Remember me" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });

  it("toggles password visibility without changing the value", () => {
    render(<LoginScreen />);
    const password = screen.getByLabelText("Password");
    fireEvent.change(password, { target: { value: "secret" } });
    expect((password as HTMLInputElement).type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(fetch).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Password") as HTMLInputElement).type).toBe("text");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("secret");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect((screen.getByLabelText("Password") as HTMLInputElement).type).toBe("password");
  });
});

async function alertText(): Promise<string> {
  const alert = await screen.findByRole("alert");
  return (alert.textContent ?? "").replace(/\s+/g, " ").trim();
}

function fill(): void {
  fireEvent.change(screen.getByLabelText("Email Address"), { target: { value: "person@act.local" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret" } });
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
