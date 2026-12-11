"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { formatBangkokDateTime } from "@act/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createDataColumns, DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { ResetButton } from "@/components/ui/record-summary";
import { publicApiBaseUrl } from "@/config/public-env";
import { readSession } from "@/features/auth/session-memory";
import { permits } from "@/features/shell/navigation";

type PermissionEffect = "manage" | "view" | "deny";
type RoleCode = "SUPER_ADMIN" | "ADMIN" | "CS" | "DOC";

export type ManagedUser = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
  email: string;
  role: RoleCode;
  status: "active" | "inactive";
  version: number;
  createdAt: string;
  updatedAt: string;
};

type SessionPayload = {
  user: { id: string; role?: string };
  permissions: Record<string, PermissionEffect>;
};

type ListResponse = {
  items: ManagedUser[];
  page: number;
  limit: number;
  total: number;
};

const ROLES: RoleCode[] = ["SUPER_ADMIN", "ADMIN", "CS", "DOC"];
const PLACEHOLDER = "—";

export function displayName(firstName: string | null, lastName: string | null): string {
  const name = [firstName, lastName].filter((part) => part && part.trim()).join(" ");
  return name || PLACEHOLDER;
}

export function canEditUser(user: ManagedUser, actorId: string | undefined): boolean {
  return user.role !== "SUPER_ADMIN" || user.id === actorId;
}

export function UsersScreen() {
  const token = useBrowserToken();
  const session = useQuery({
    queryKey: ["session", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => api<SessionPayload>("/api/v1/auth/session", token),
  });
  const canManage = permits(session.data?.user?.role, session.data?.permissions ?? {}, "users.manage", "manage");

  if (!token) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>User Management</CardTitle>
        </CardHeader>
        <CardContent>
          <p>Sign in required.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="page-frame">
      <div className="page-heading">
        <div>
          <h1>User Management</h1>
          <p className="page-lead">Employee accounts for ACT.</p>
        </div>
      </div>
      {session.isLoading ? <p>Loading users.</p> : null}
      {session.isError ? <p role="alert">{errorMessage(session.error)}</p> : null}
      {session.isSuccess && !canManage ? <p>You cannot manage users.</p> : null}
      {session.isSuccess && canManage ? (
        <UserDirectory token={token} actorId={session.data.user.id} />
      ) : null}
    </div>
  );
}

function UserDirectory({ token, actorId }: { token: string; actorId: string }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const query = useQuery({
    queryKey: ["users", email, role, status, page],
    retry: false,
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
        sort: "email",
        order: "asc",
      });
      if (email.trim()) params.set("email", email.trim());
      if (role) params.set("role", role);
      if (status) params.set("status", status);
      return api<ListResponse>(`/api/v1/users?${params.toString()}`, token);
    },
  });
  const columns = userColumns(actorId, setEditing);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Users</CardTitle>
        <button type="button" onClick={() => setCreating(true)}>
          Create user
        </button>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap gap-2">
          <label>
            Search email
            <input
              aria-label="Search email"
              className="border px-2 py-1"
              value={email}
              onChange={(event) => {
                setPage(1);
                setEmail(event.target.value);
              }}
            />
          </label>
          <label>
            Role
            <select
              aria-label="Role filter"
              className="border px-2 py-1"
              value={role}
              onChange={(event) => {
                setPage(1);
                setRole(event.target.value);
              }}
            >
              <option value="">All roles</option>
              {ROLES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select
              aria-label="Status filter"
              className="border px-2 py-1"
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value);
              }}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <ResetButton
            onClick={() => {
              setPage(1);
              setEmail("");
              setRole("");
              setStatus("");
            }}
          />
        </div>
        {query.isLoading ? <p>Loading users.</p> : null}
        {query.isError ? (
          <div>
            <p role="alert">{errorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()}>
              Retry
            </button>
          </div>
        ) : null}
        {query.isSuccess && query.data.items.length === 0 ? <p>No users.</p> : null}
        {query.isSuccess && query.data.items.length > 0 ? (
          <DataTable columns={columns} data={query.data.items} caption="Users" getRowId={(row) => row.id} />
        ) : null}
        <div className="mt-4 flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
            Previous
          </button>
          <span>
            Page {page}
            {query.data ? ` of ${Math.max(1, Math.ceil(query.data.total / 20))}` : ""}
          </span>
          <button
            type="button"
            disabled={!query.data || page * 20 >= query.data.total}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </button>
        </div>
      </CardContent>
      {creating ? <CreateUserDialog token={token} onClose={() => setCreating(false)} /> : null}
      {editing ? <EditUserDialog token={token} user={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

const userHelper = createDataColumns<ManagedUser>();

function userColumns(actorId: string, onEdit: (user: ManagedUser) => void) {
  return userHelper.columns([
    userHelper.display({
      id: "name",
      header: "Name",
      cell: (info) => displayName(info.row.original.firstName, info.row.original.lastName),
    }),
    userHelper.accessor("nickname", {
      header: "Nickname",
      cell: (info) => info.getValue() || PLACEHOLDER,
    }),
    userHelper.accessor("email", { header: "Email" }),
    userHelper.accessor("role", { header: "Role" }),
    userHelper.accessor("status", {
      header: "Status",
      cell: (info) => <Badge variant={info.getValue() === "active" ? "success" : "neutral"}>{info.getValue()}</Badge>,
    }),
    userHelper.accessor("createdAt", {
      header: "Created At",
      cell: (info) => formatBangkokDateTime(info.getValue()),
    }),
    userHelper.accessor("updatedAt", {
      header: "Updated At",
      cell: (info) => formatBangkokDateTime(info.getValue()),
    }),
    userHelper.display({
      id: "actions",
      header: "Actions",
      cell: (info) =>
        canEditUser(info.row.original, actorId) ? (
          <button type="button" onClick={() => onEdit(info.row.original)}>
            Edit
          </button>
        ) : (
          PLACEHOLDER
        ),
    }),
  ]);
}

function CreateUserDialog({ token, onClose }: { token: string; onClose: () => void }) {
  const client = useQueryClient();
  const titleId = useId();
  const passwordId = useId();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<RoleCode>("CS");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const mutation = useMutation({
    mutationFn: (body: Record<string, string>) =>
      api<ManagedUser>("/api/v1/users", token, { method: "POST", body }),
    onSuccess: async () => {
      setPassword("");
      await client.invalidateQueries({ queryKey: ["users"] });
      onClose();
    },
  });

  function submit(event: FormEvent): void {
    event.preventDefault();
    const errors = requiredErrors({
      firstName,
      lastName,
      nickname,
      email,
      password,
      requirePassword: true,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    mutation.mutate({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      nickname: nickname.trim(),
      email: email.trim(),
      password,
      role,
    });
  }

  return (
    <Dialog titleId={titleId} title="Create user" onClose={onClose}>
      <form onSubmit={submit}>
        <ProfileFields
          firstName={firstName}
          lastName={lastName}
          nickname={nickname}
          email={email}
          role={role}
          fieldErrors={fieldErrors}
          onFirstName={setFirstName}
          onLastName={setLastName}
          onNickname={setNickname}
          onEmail={setEmail}
          onRole={setRole}
        />
        <PasswordField
          id={passwordId}
          value={password}
          show={showPassword}
          error={fieldErrors.password}
          onChange={setPassword}
          onToggle={() => setShowPassword((current) => !current)}
        />
        {mutation.isError ? <p role="alert">{apiErrorMessage(mutation.error)}</p> : null}
        <button type="submit" disabled={mutation.isPending}>
          Create user
        </button>
      </form>
    </Dialog>
  );
}

function EditUserDialog({
  token,
  user,
  onClose,
}: {
  token: string;
  user: ManagedUser;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const titleId = useId();
  const [baseline, setBaseline] = useState(user);
  const [firstName, setFirstName] = useState(user.firstName ?? "");
  const [lastName, setLastName] = useState(user.lastName ?? "");
  const [nickname, setNickname] = useState(user.nickname ?? "");
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState<RoleCode>(user.role);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [partialNotice, setPartialNotice] = useState("");
  const mutation = useMutation({
    mutationFn: async () => saveUser(token, baseline, { firstName, lastName, nickname, email, role }),
    onSuccess: async (result) => {
      setBaseline(result.user);
      if (result.partialMessage) {
        setPartialNotice(result.partialMessage);
        await client.invalidateQueries({ queryKey: ["users"] });
        return;
      }
      await client.invalidateQueries({ queryKey: ["users"] });
      onClose();
    },
  });
  const statusChange = useMutation({
    mutationFn: (next: "active" | "inactive") =>
      api<ManagedUser>(`/api/v1/users/${baseline.id}/${next === "active" ? "activate" : "deactivate"}`, token, {
        method: "POST",
        body: { version: baseline.version },
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["users"] });
      onClose();
    },
  });

  function submit(event: FormEvent): void {
    event.preventDefault();
    setPartialNotice("");
    const errors = requiredErrors({
      firstName,
      lastName,
      nickname,
      email,
      password: "",
      requirePassword: false,
      original: baseline,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    mutation.mutate();
  }

  return (
    <Dialog titleId={titleId} title="Edit user" onClose={onClose}>
      <form onSubmit={submit}>
        <ProfileFields
          firstName={firstName}
          lastName={lastName}
          nickname={nickname}
          email={email}
          role={role}
          fieldErrors={fieldErrors}
          onFirstName={setFirstName}
          onLastName={setLastName}
          onNickname={setNickname}
          onEmail={setEmail}
          onRole={setRole}
        />
        {partialNotice ? <p role="alert">{partialNotice}</p> : null}
        {mutation.isError ? <p role="alert">{apiErrorMessage(mutation.error)}</p> : null}
        {statusChange.isError ? <p role="alert">{apiErrorMessage(statusChange.error)}</p> : null}
        <button type="submit" disabled={mutation.isPending}>
          Save changes
        </button>
        <button
          type="button"
          disabled={statusChange.isPending}
          onClick={() => statusChange.mutate(baseline.status === "active" ? "inactive" : "active")}
        >
          {baseline.status === "active" ? "Deactivate" : "Activate"}
        </button>
      </form>
    </Dialog>
  );
}

async function saveUser(
  token: string,
  baseline: ManagedUser,
  input: { firstName: string; lastName: string; nickname: string; email: string; role: RoleCode },
): Promise<{ user: ManagedUser; partialMessage: string }> {
  const profile = changedProfile(baseline, input);
  const emailChanged = input.email.trim() !== baseline.email;
  let current = baseline;
  let profileSaved = false;
  if (emailChanged || Object.keys(profile).length > 0) {
    current = await api<ManagedUser>(`/api/v1/users/${baseline.id}`, token, {
      method: "PATCH",
      body: { email: input.email.trim(), version: baseline.version, ...profile },
    });
    profileSaved = true;
  }
  if (input.role === current.role) {
    return { user: current, partialMessage: "" };
  }
  try {
    const updated = await api<ManagedUser>(`/api/v1/users/${baseline.id}/role`, token, {
      method: "PUT",
      body: { role: input.role, version: current.version },
    });
    return { user: updated, partialMessage: "" };
  } catch (error) {
    if (!profileSaved) {
      throw error;
    }
    return {
      user: current,
      partialMessage: `The profile was saved, but the role was not changed. ${apiErrorMessage(error)}`,
    };
  }
}

function changedProfile(
  baseline: ManagedUser,
  input: { firstName: string; lastName: string; nickname: string },
): Record<string, string> {
  const profile: Record<string, string> = {};
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const nickname = input.nickname.trim();
  if (firstName !== (baseline.firstName ?? "")) profile.firstName = firstName;
  if (lastName !== (baseline.lastName ?? "")) profile.lastName = lastName;
  if (nickname !== (baseline.nickname ?? "")) profile.nickname = nickname;
  return profile;
}

function requiredErrors(input: {
  firstName: string;
  lastName: string;
  nickname: string;
  email: string;
  password: string;
  requirePassword: boolean;
  original?: ManagedUser;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const names = [
    ["firstName", "First name", input.firstName, input.original?.firstName ?? null],
    ["lastName", "Last name", input.lastName, input.original?.lastName ?? null],
    ["nickname", "Nickname", input.nickname, input.original?.nickname ?? null],
  ] as const;
  for (const [key, label, value, original] of names) {
    if (value.trim()) {
      continue;
    }
    if (!input.original || original) {
      errors[key] = `${label} is required.`;
    }
  }
  if (!input.email.trim()) {
    errors.email = "Email is required.";
  }
  if (input.requirePassword && input.password.length === 0) {
    errors.password = "Initial password is required.";
  }
  return errors;
}

function ProfileFields(props: {
  firstName: string;
  lastName: string;
  nickname: string;
  email: string;
  role: RoleCode;
  fieldErrors: Record<string, string>;
  onFirstName: (value: string) => void;
  onLastName: (value: string) => void;
  onNickname: (value: string) => void;
  onEmail: (value: string) => void;
  onRole: (value: RoleCode) => void;
}) {
  return (
    <>
      <Field label="First name" value={props.firstName} error={props.fieldErrors.firstName} onChange={props.onFirstName} />
      <Field label="Last name" value={props.lastName} error={props.fieldErrors.lastName} onChange={props.onLastName} />
      <Field label="Nickname" value={props.nickname} error={props.fieldErrors.nickname} onChange={props.onNickname} />
      <Field label="Email" value={props.email} error={props.fieldErrors.email} onChange={props.onEmail} type="email" />
      <label>
        Role
        <select
          aria-label="Role"
          value={props.role}
          onChange={(event) => props.onRole(event.target.value as RoleCode)}
        >
          {ROLES.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function Field({
  label,
  value,
  error,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <label>
      {label}
      <Input aria-label={label} type={type} value={value} aria-invalid={error ? true : undefined} onChange={(event) => onChange(event.target.value)} />
      {error ? <p role="alert">{error}</p> : null}
    </label>
  );
}

function PasswordField({
  id,
  value,
  show,
  error,
  onChange,
  onToggle,
}: {
  id: string;
  value: string;
  show: boolean;
  error?: string;
  onChange: (value: string) => void;
  onToggle: () => void;
}) {
  return (
    <label>
      Initial password
      <Input
        id={id}
        aria-label="Initial password"
        type={show ? "text" : "password"}
        autoComplete="new-password"
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <button type="button" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={onToggle}>
        {show ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </label>
  );
}

function Dialog({
  titleId,
  title,
  onClose,
  children,
}: {
  titleId: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-6">
        <h2 id={titleId}>{title}</h2>
        {children}
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function useBrowserToken(): string | null {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    try {
      setToken(readSession()?.accessToken ?? null);
    } catch {
      setToken(null);
    }
  }, []);
  return token;
}

class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function api<T>(path: string, token: string | null, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`${publicApiBaseUrl()}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (!response.ok) {
    throw new ApiRequestError(body?.message ?? "Request failed", response.status);
  }
  return body as T;
}

function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "Email already exists.";
    if (error.status === 403) return "You cannot change this user.";
    if (error.status === 400) return "Check the entered values and try again.";
    return error.message;
  }
  return error instanceof Error ? error.message : "Request failed";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}
