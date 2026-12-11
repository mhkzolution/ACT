import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContactsScreen } from "@/features/contacts/contacts-screen";
import { PartiesScreen } from "@/features/parties/parties-screen";

vi.mock("@/features/auth/session-memory", () => ({
  readSession: () => ({ accessToken: "token", refreshToken: "refresh" }),
}));

const recordId = "10000000-0000-4000-8000-000000000099";

const party = {
  id: recordId,
  code: "CUS-000010",
  companyName: "Acme",
  taxId: null,
  afdsCustomerCode: null,
  address: "1 Road",
  subDistrict: "Sub",
  district: "District",
  province: "Bangkok",
  postalCode: "10110",
  country: "TH",
  phone: null,
  email: null,
  status: "active",
  version: 1,
};

const contact = {
  id: recordId,
  parentType: "customer",
  parentId: recordId,
  contactName: "Ada",
  position: null,
  department: null,
  phone: null,
  mobile: null,
  email: null,
  notes: null,
  status: "active",
  version: 1,
};

function json(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
}

function renderParties(kind: "customer" | "shipper" | "consignee", role: string, effect: "deny" | undefined): void {
  const key = `${kind}_history.view`;
  vi.stubGlobal("fetch", (url: string) => {
    if (url.includes("/auth/session")) {
      return json({ user: { role }, permissions: effect ? { [key]: effect } : {} });
    }
    if (url.includes("/history")) return json({ items: [] });
    return json(party);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PartiesScreen kind={kind} mode="detail" partyId={recordId} />
    </QueryClientProvider>,
  );
}

describe("history visibility", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(["customer", "shipper", "consignee"] as const)("shows %s history for SUPER_ADMIN when the stored effect is deny", async (kind) => {
    renderParties(kind, "SUPER_ADMIN", "deny");
    expect(await screen.findByText("Acme", { exact: false })).toBeTruthy();
    expect(screen.getByText("History")).toBeTruthy();
  });

  it("hides customer history for ADMIN when the stored effect is deny", async () => {
    renderParties("customer", "ADMIN", "deny");
    expect(await screen.findByText("Acme", { exact: false })).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
  });

  it("shows contact history for SUPER_ADMIN when the key is missing and hides it for ADMIN deny", async () => {
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) return json({ user: { role: "SUPER_ADMIN" }, permissions: {} });
      if (url.includes("/history")) return json({ items: [] });
      return json(contact);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ContactsScreen mode="detail" contactId={recordId} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("History")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", (url: string) => {
      if (url.includes("/auth/session")) {
        return json({ user: { role: "ADMIN" }, permissions: { "contact_history.view": "deny" } });
      }
      return json(contact);
    });
    const denied = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={denied}>
        <ContactsScreen mode="detail" contactId={recordId} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Ada")).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
  });
});
