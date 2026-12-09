import { afterEach, describe, expect, it, vi } from "vitest";
import {
  demoActualBookings,
  demoAllocations,
  demoContacts,
  demoFreightBookings,
  demoPools,
  demoRecordCounts,
  demoSpareBookings,
  demoVoyages,
} from "./catalog";
import { readDemoGet } from "./read-demo-get";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("demonstration dataset", () => {
  it("stays out of API calls until the public flag is on", () => {
    expect(readDemoGet("/api/v1/freight-bookings?page=1&limit=20")).toBeUndefined();
    expect(readDemoGet("/api/v1/auth/session")).toBeUndefined();
    vi.stubEnv("NODE_ENV", "development");
    const customers = readDemoGet("/api/v1/customers?page=1&limit=20") as { total: number };
    expect(customers.total).toBeGreaterThan(0);
    vi.stubEnv("NEXT_PUBLIC_ACT_DEMO", "0");
    expect(readDemoGet("/api/v1/customers?page=1&limit=20")).toBeUndefined();
  });

  it("keeps fictional records internally consistent", () => {
    vi.stubEnv("NEXT_PUBLIC_ACT_DEMO", "1");
    const counts = demoRecordCounts();
    expect(counts.customers).toBeGreaterThanOrEqual(8);
    expect(counts.freightBookings).toBeGreaterThanOrEqual(10);
    expect(counts.actualBookings).toBeGreaterThanOrEqual(8);
    expect(counts.pools).toBeGreaterThanOrEqual(6);
    expect(counts.docTasks).toBeGreaterThanOrEqual(8);

    for (const booking of demoFreightBookings) {
      expect(demoVoyages.some((item) => item.id === booking.voyageId)).toBe(true);
      expect(booking.vesselName.length).toBeGreaterThan(0);
      if (booking.customerContactId) {
        const contact = demoContacts.find((item) => item.id === booking.customerContactId);
        expect(contact?.parentId).toBe(booking.customerId);
      }
    }

    for (const pool of demoPools) {
      for (const row of pool.quantities) {
        expect(row.availableQuantity).toBe(row.agreedQuantity - row.reservedQuantity - row.confirmedQuantity);
        expect(row.availableQuantity).toBeGreaterThanOrEqual(0);
      }
    }

    for (const booking of demoSpareBookings) {
      const pool = demoPools.find((item) => item.id === booking.monthlyPoolId);
      expect(pool?.destinationId).toBe(booking.destinationId);
    }

    for (const booking of demoActualBookings) {
      if (!booking.allocationId || booking.cancellationKind === "reduction") {
        continue;
      }
      const allocation = demoAllocations.find((item) => item.id === booking.allocationId);
      expect(allocation?.containerType).toBe(booking.containerType);
      expect(allocation?.quantity).toBe(booking.quantity);
      expect(allocation?.actualBookingId).toBe(booking.id);
    }
  });

  it("filters, pages, and leaves real records on the API", () => {
    vi.stubEnv("NEXT_PUBLIC_ACT_DEMO", "1");
    const freight = readDemoGet("/api/v1/freight-bookings?page=1&limit=5&q=Siam&status=draft") as {
      items: Array<{ customerCompanyName: string }>;
      total: number;
    };
    expect(freight.items.length).toBeGreaterThan(0);
    expect(freight.items.every((item) => item.customerCompanyName.includes("Siam"))).toBe(true);
    expect(freight.total).toBeGreaterThanOrEqual(freight.items.length);

    const second = readDemoGet("/api/v1/carriers?page=2&limit=3") as { items: unknown[]; page: number; total: number };
    expect(second.page).toBe(2);
    expect(second.items).toHaveLength(3);
    expect(second.total).toBe(8);

    expect(readDemoGet("/api/v1/auth/session")).toBeUndefined();
    expect(readDemoGet("/api/v1/freight-bookings/10000000-0000-4000-8000-000000000031")).toBeUndefined();

    const contacts = readDemoGet("/api/v1/contacts?parentType=customer&parentId=11111111-1111-4111-8111-000000000401") as {
      items: Array<{ parentId: string }>;
    };
    expect(contacts.items.length).toBeGreaterThan(0);
    expect(contacts.items.every((item) => item.parentId.endsWith("000000000401"))).toBe(true);

    const eligible = readDemoGet("/api/v1/actual-bookings/11111111-1111-4111-8111-000000001108/eligible-allocations") as {
      items: Array<{ containerType: string; quantity: number; actualBookingId: string | null }>;
    };
    expect(eligible.items).toEqual([
      expect.objectContaining({ containerType: "40HC", quantity: 2, actualBookingId: null }),
    ]);
  });
});
