export type LoginFieldErrors = {
  email?: string;
  password?: string;
};

export type LoginFormErrorKind = "credentials" | "connection" | "general";

const EMAIL_MAX = 320;
const PASSWORD_MAX = 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const REMEMBERED_EMAIL_KEY = "act.remembered-email";
export const LOGIN_CREDENTIAL_ERROR = "Invalid email or password. Please try again.";
export const LOGIN_CONNECTION_ERROR = "Unable to connect to ACT server. Please try again.";

export function loginFieldErrors(email: string, password: string): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const trimmedEmail = email.trim();
  if (trimmedEmail.length === 0) {
    errors.email = "Email is required.";
  } else if (trimmedEmail.length > EMAIL_MAX) {
    errors.email = "Email must be 320 characters or fewer.";
  } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = "Enter a valid email address.";
  }
  if (password.length === 0) {
    errors.password = "Password is required.";
  } else if (password.length > PASSWORD_MAX) {
    errors.password = "Password must be 1024 characters or fewer.";
  }
  return errors;
}

export function loginFailureMessage(
  status: number,
  body: { message?: string } | null,
  retryAfter: string | null,
): string {
  if (status === 401) {
    return LOGIN_CREDENTIAL_ERROR;
  }
  if (status === 429) {
    const base = body?.message ?? "Too many requests";
    if (retryAfter && /^\d+$/.test(retryAfter)) {
      return `${base}. Try again in ${retryAfter} seconds.`;
    }
    return base;
  }
  if (status === 503) {
    return body?.message ?? "Service unavailable";
  }
  if (status === 400) {
    return body?.message ?? "Invalid request";
  }
  return LOGIN_CONNECTION_ERROR;
}

export function loginFormErrorKind(message: string): LoginFormErrorKind {
  if (message === LOGIN_CREDENTIAL_ERROR) {
    return "credentials";
  }
  if (message === LOGIN_CONNECTION_ERROR) {
    return "connection";
  }
  return "general";
}

export function readRememberedEmail(storage: Pick<Storage, "getItem">): string {
  try {
    const value = storage.getItem(REMEMBERED_EMAIL_KEY)?.trim() ?? "";
    if (!value || value.length > EMAIL_MAX || !EMAIL_PATTERN.test(value)) {
      return "";
    }
    return value;
  } catch {
    return "";
  }
}

export function persistRememberedEmail(
  storage: Pick<Storage, "setItem" | "removeItem">,
  email: string,
  remember: boolean,
): void {
  if (!remember) {
    storage.removeItem(REMEMBERED_EMAIL_KEY);
    return;
  }
  storage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
}
