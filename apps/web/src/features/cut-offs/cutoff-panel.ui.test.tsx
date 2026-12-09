import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CutoffPanel } from "./cutoff-panel";

const voyageId = "10000000-0000-4000-8000-000000000091";
const cutoff = {
  id: "10000000-0000-4000-8000-0000000000c1",
  voyageId,
  cutoffType: "cy",
  cutoffAt: "2026-12-20T03:00:00.000Z",
  version: 1,
};

function renderPanel(props: { voyageActive: boolean; canCreate: boolean; canUpdate: boolean; canDelete: boolean }): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CutoffPanel token="token" voyageId={voyageId} {...props} />
    </QueryClientProvider>,
  );
}

const historyItem = {
  id: "10000000-0000-4000-8000-0000000000h1",
  fieldName: "cutoffAt",
  previousValue: null,
  newValue: "2026-12-20T03:00:00.000Z",
  reason: "Carrier notice",
  actorUserId: "10000000-0000-4000-8000-0000000000a1",
  source: "manual",
  createdAt: "2026-12-08T03:00:00.000Z",
};

const deletedCutoff = {
  id: "10000000-0000-4000-8000-0000000000d1",
  cutoffType: "vgm",
  cutoffAt: "2026-12-19T03:00:00.000Z",
  deletedAt: "2026-12-21T03:00:00.000Z",
};

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

function stubReads(active: unknown, options?: { deleted?: unknown; history?: unknown; listStatus?: number; historyStatus?: number }): void {
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return json({ message: "Voyage is inactive" }, 409);
    if (url.includes("/history")) return json(options?.historyStatus ? options.history : { items: options?.history ?? [] }, options?.historyStatus ?? 200);
    if (url.includes("/deleted")) return json({ items: options?.deleted ?? [] });
    return json(active, options?.listStatus ?? 200);
  });
}

describe("cut-off panel", () => {
  it("shows an empty list and the create form on an active voyage", async () => {
    stubReads({ items: [] });
    renderPanel({ voyageActive: true, canCreate: true, canUpdate: true, canDelete: true });
    expect(await screen.findByText("No cut-off records.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add cut-off" })).toBeTruthy();
    expect(screen.queryByText(/notification/i)).toBeNull();
    expect(screen.queryByText("History")).toBeNull();
  });

  it("shows separate rows of the same type in Bangkok time and hides ids", async () => {
    stubReads({
      items: [cutoff, { ...cutoff, id: "10000000-0000-4000-8000-0000000000c2", cutoffAt: "2026-12-21T03:00:00.000Z" }],
    }, { history: [] });
    renderPanel({ voyageActive: true, canCreate: false, canUpdate: true, canDelete: true });
    expect(await screen.findByText(/CY · 2026-12-20 10:00 Asia\/Bangkok/)).toBeTruthy();
    expect(screen.getByText(/CY · 2026-12-21 10:00 Asia\/Bangkok/)).toBeTruthy();
    expect(screen.queryByText(cutoff.id)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Edit cut-off" })).toHaveLength(2);
  });

  it("hides mutation controls on an inactive voyage and still shows the record", async () => {
    stubReads({ items: [cutoff] }, { history: [historyItem] });
    renderPanel({ voyageActive: false, canCreate: true, canUpdate: true, canDelete: true });
    expect(await screen.findByText(/CY · 2026-12-20 10:00 Asia\/Bangkok/)).toBeTruthy();
    expect(screen.getByText("Cut-off changes are unavailable while this voyage is inactive.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add cut-off" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit cut-off" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete cut-off" })).toBeNull();
    expect(await screen.findByText("Cut-off history")).toBeTruthy();
    expect(screen.getByText("manual")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });

  it("shows the API inactive error and requires a delete reason", async () => {
    stubReads({ items: [cutoff] });
    renderPanel({ voyageActive: true, canCreate: false, canUpdate: false, canDelete: true });
    fireEvent.click(await screen.findByRole("button", { name: "Delete cut-off" }));
    const confirm = screen.getByRole("button", { name: "Confirm delete" });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Delete reason (required)"), { target: { value: "Carrier withdrew" } });
    fireEvent.click(confirm);
    expect((await screen.findByRole("alert")).textContent).toContain("Voyage is inactive");
  });

  it("shows a load error and a retry", async () => {
    stubReads({ message: "Request failed" }, { listStatus: 500 });
    renderPanel({ voyageActive: true, canCreate: false, canUpdate: false, canDelete: false });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("shows history without mutation grants and keeps an empty history readable", async () => {
    stubReads({ items: [cutoff] }, { history: [] });
    renderPanel({ voyageActive: true, canCreate: false, canUpdate: false, canDelete: false });
    expect(await screen.findByText("No cut-off history.")).toBeTruthy();
    expect(screen.getByText("Cut-off history")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit cut-off" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete cut-off" })).toBeNull();
  });

  it("shows a deleted cut-off only in the deleted section and opens its history", async () => {
    stubReads({ items: [cutoff] }, { deleted: [deletedCutoff], history: [historyItem] });
    renderPanel({ voyageActive: true, canCreate: true, canUpdate: true, canDelete: true });
    expect(await screen.findByText(/Deleted · VGM · 2026-12-19 10:00 Asia\/Bangkok/)).toBeTruthy();
    expect(screen.getByText(/This record stays deleted/)).toBeTruthy();
    expect(screen.getAllByText("Cut-off history").length).toBeGreaterThan(1);
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Edit cut-off" })).toHaveLength(1);
  });

  it("shows a history error and retries that read", async () => {
    stubReads({ items: [cutoff] }, { history: { message: "Request failed" }, historyStatus: 500 });
    renderPanel({ voyageActive: false, canCreate: false, canUpdate: false, canDelete: false });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit cut-off" })).toBeNull();
  });
});