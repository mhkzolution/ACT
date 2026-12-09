"use client";

import { CircleAlert, Eye, EyeOff, Loader2, Mail, WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ActLogo } from "@/components/brand/act-logo";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { publicApiBaseUrl } from "@/config/public-env";
import {
  LOGIN_CONNECTION_ERROR,
  loginFailureMessage,
  loginFieldErrors,
  loginFormErrorKind,
  persistRememberedEmail,
  readRememberedEmail,
  type LoginFieldErrors,
  type LoginFormErrorKind,
} from "./login";
import { saveSession } from "./session-memory";

const LOGIN_BACKGROUND_SRC = "/brand/login-background.jpg";

type LoginResponse = {
  accessToken?: string;
  refreshToken?: string;
  message?: string;
};

export function LoginScreen() {
  const router = useRouter();
  const emailId = useId();
  const passwordId = useId();
  const rememberId = useId();
  const emailErrorId = useId();
  const passwordErrorId = useId();
  const submitLock = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [backgroundFailed, setBackgroundFailed] = useState(false);

  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get("reason");
    if (reason === "session-expired") {
      setNotice("Your session has expired. Sign in again.");
    }
    const savedEmail = readRememberedEmail(window.localStorage);
    if (savedEmail) {
      setEmail(savedEmail);
      setRemember(true);
    }
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitLock.current) {
      return;
    }
    const nextErrors = loginFieldErrors(email, password);
    setFieldErrors(nextErrors);
    setFormError(null);
    if (nextErrors.email || nextErrors.password) {
      return;
    }
    submitLock.current = true;
    setPending(true);
    try {
      const response = await fetch(new URL("/api/v1/auth/login", publicApiBaseUrl()), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = (await response.json().catch(() => null)) as LoginResponse | null;
      if (!response.ok) {
        setFormError(loginFailureMessage(response.status, body, response.headers.get("Retry-After")));
        return;
      }
      if (!body?.accessToken || !body.refreshToken) {
        setFormError(LOGIN_CONNECTION_ERROR);
        return;
      }
      try {
        persistRememberedEmail(window.localStorage, email, remember);
      } catch {
        // Remember-me is optional. Sign-in still completes.
      }
      saveSession({ accessToken: body.accessToken, refreshToken: body.refreshToken });
      setPassword("");
      router.push("/");
    } catch {
      setFormError(LOGIN_CONNECTION_ERROR);
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  }

  const formErrorKind: LoginFormErrorKind | null = formError ? loginFormErrorKind(formError) : null;

  return (
    <main className="login-screen">
      {backgroundFailed ? (
        <div className="login-fallback" aria-hidden="true" />
      ) : (
        <img
          className="login-background"
          src={LOGIN_BACKGROUND_SRC}
          alt=""
          onError={() => setBackgroundFailed(true)}
        />
      )}
      <div className="login-overlay" aria-hidden="true" />
      <Card className="login-card">
        <header className="login-brand">
          <ActLogo />
          <span className="login-mark" aria-hidden="true" />
        </header>
        {notice ? (
          <p role="status" className="login-notice">
            {notice}
          </p>
        ) : null}
        <form className="login-form" aria-busy={pending} onSubmit={onSubmit} noValidate>
          <div className="login-field">
            <label htmlFor={emailId}>Email Address</label>
            <div className="login-control login-control-with-icon">
              <Mail className="login-control-icon" aria-hidden="true" size={18} strokeWidth={1.75} />
              <Input
                id={emailId}
                name="email"
                type="email"
                autoComplete="username"
                inputMode="email"
                placeholder="Enter your company email"
                required
                disabled={pending}
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={fieldErrors.email ? emailErrorId : undefined}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            {fieldErrors.email ? (
              <p id={emailErrorId} className="login-field-error">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>
          <div className="login-field">
            <label htmlFor={passwordId}>Password</label>
            <div className="login-control login-control-with-action">
              <Input
                id={passwordId}
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                required
                disabled={pending}
                aria-invalid={fieldErrors.password ? true : undefined}
                aria-describedby={fieldErrors.password ? passwordErrorId : undefined}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="login-reveal"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                aria-controls={passwordId}
                disabled={pending}
                onClick={() => setShowPassword((current) => !current)}
              >
                {showPassword ? (
                  <EyeOff aria-hidden="true" size={18} strokeWidth={1.75} />
                ) : (
                  <Eye aria-hidden="true" size={18} strokeWidth={1.75} />
                )}
              </button>
            </div>
            {fieldErrors.password ? (
              <p id={passwordErrorId} className="login-field-error">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>
          <div className="login-remember">
            <input
              id={rememberId}
              name="remember"
              type="checkbox"
              checked={remember}
              disabled={pending}
              onChange={(event) => setRemember(event.target.checked)}
            />
            <label htmlFor={rememberId}>Remember me</label>
          </div>
          {formError ? (
            <div role="alert" className={`login-banner login-banner-${formErrorKind ?? "general"}`}>
              {formErrorKind === "connection" ? (
                <WifiOff aria-hidden="true" size={18} strokeWidth={1.75} />
              ) : (
                <CircleAlert aria-hidden="true" size={18} strokeWidth={1.75} />
              )}
              <p>{formError}</p>
            </div>
          ) : null}
          <button type="submit" className="login-submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" size={18} /> : null}
            {"Sign in"}
          </button>
          <p className="sr-only" role="status" aria-live="polite">{pending ? "Signing in" : ""}</p>
        </form>
      </Card>
    </main>
  );
}
