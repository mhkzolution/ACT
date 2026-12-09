import {
  cutoffsForVoyage,
  demoActualBookings,
  demoAllocationHistory,
  demoAllocations,
  demoCarriers,
  demoConsignees,
  demoContacts,
  demoCustomers,
  demoCutoffHistory,
  demoDeletedCutoffs,
  demoDestinations,
  demoFieldHistory,
  demoFreightBookings,
  demoPoolHistory,
  demoPools,
  demoShippers,
  demoSpareBookings,
  demoSpareHistory,
  demoTasks,
  demoVessels,
  demoVoyages,
  isDemoRecordId,
  type DemoAllocation,
} from "./catalog";
import { isDemoDatasetEnabled } from "./demo-mode";

export function takeDemoGet<T>(path: string, method?: string): T | undefined {
  if (method && method !== "GET") {
    return undefined;
  }
  const body = readDemoGet(path);
  return body === undefined ? undefined : (body as T);
}

export function readDemoGet(path: string): unknown | undefined {
  if (!isDemoDatasetEnabled()) {
    return undefined;
  }
  const url = new URL(path, "http://act.local");
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] !== "api" || parts[1] !== "v1") {
    return undefined;
  }
  const resource = parts[2];
  const id = parts[3];
  const sub = parts[4];
  const extra = parts[5];
  if (resource === "auth") {
    return undefined;
  }
  if (id && !isDemoRecordId(id)) {
    return undefined;
  }

  if (!id) {
    return listResource(resource, url);
  }
  if (sub) {
    return subResource(resource, id, extra ? `${sub}/${extra}` : sub);
  }
  return recordResource(resource, id);
}

function listResource(resource: string | undefined, url: URL): unknown | undefined {
  switch (resource) {
    case "carriers":
      return page(filterStatus(search(demoCarriers, url, ["code", "name", "scac"]), url), url);
    case "destinations":
      return page(filterStatus(search(demoDestinations, url, ["code", "name", "portCode"]), url), url);
    case "vessels":
      return page(filterVessels(url), url);
    case "voyages":
      return page(filterVoyages(url), url);
    case "customers":
      return page(filterParties(demoCustomers, url), url);
    case "shippers":
      return page(filterParties(demoShippers, url), url);
    case "consignees":
      return page(filterParties(demoConsignees, url), url);
    case "contacts":
      return { items: filterContacts(url) };
    case "freight-bookings":
      return page(filterFreight(url), url);
    case "monthly-pools":
      return page(demoPools, url);
    case "spare-bookings":
      return page(demoSpareBookings, url);
    default:
      return undefined;
  }
}

function recordResource(resource: string | undefined, id: string): unknown | undefined {
  switch (resource) {
    case "carriers":
      return demoCarriers.find((item) => item.id === id);
    case "destinations":
      return demoDestinations.find((item) => item.id === id);
    case "vessels":
      return demoVessels.find((item) => item.id === id);
    case "voyages":
      return demoVoyages.find((item) => item.id === id);
    case "customers":
      return demoCustomers.find((item) => item.id === id);
    case "shippers":
      return demoShippers.find((item) => item.id === id);
    case "consignees":
      return demoConsignees.find((item) => item.id === id);
    case "contacts":
      return demoContacts.find((item) => item.id === id);
    case "freight-bookings":
      return demoFreightBookings.find((item) => item.id === id);
    case "monthly-pools":
      return demoPools.find((item) => item.id === id);
    case "spare-bookings":
      return demoSpareBookings.find((item) => item.id === id);
    case "actual-bookings":
      return demoActualBookings.find((item) => item.id === id);
    default:
      return undefined;
  }
}

function subResource(resource: string | undefined, id: string, sub: string): unknown | undefined {
  if (sub === "history") {
    return history(resource, id);
  }
  if (resource === "freight-bookings" && sub === "tasks") {
    return isDemoRecordId(id) ? { items: demoTasks.filter((item) => item.bookingId === id) } : undefined;
  }
  if (resource === "voyages" && sub === "cut-offs") {
    return isDemoRecordId(id) ? { items: cutoffsForVoyage(id) } : undefined;
  }
  if (resource === "voyages" && sub === "cut-offs/deleted") {
    return isDemoRecordId(id) ? { items: demoDeletedCutoffs.filter((item) => item.voyageId === id) } : undefined;
  }
  if (resource === "vessels" && sub === "inactivation-preview") {
    return isDemoRecordId(id) ? { voyageCount: demoVoyages.filter((item) => item.vessel.id === id).length } : undefined;
  }
  if (resource === "carriers" && sub === "inactivation-preview") {
    return isDemoRecordId(id) ? { vesselCount: demoVessels.filter((item) => item.carrier.id === id).length } : undefined;
  }
  if (resource === "destinations" && sub === "inactivation-preview") {
    return isDemoRecordId(id) ? { monthlyPoolCount: demoPools.filter((item) => item.destinationId === id).length } : undefined;
  }
  if (resource === "destinations" && sub === "monthly-pool-references") {
    return destinationPools(id);
  }
  if (resource === "actual-bookings" && sub === "eligible-allocations") {
    return { items: eligibleAllocations(id) };
  }
  return undefined;
}

function history(resource: string | undefined, id: string): unknown | undefined {
  if (!isDemoRecordId(id) && resource !== "cut-offs" && resource !== "allocations") {
    return undefined;
  }
  if (resource === "monthly-pools") {
    return { items: demoPoolHistory.get(id) ?? [] };
  }
  if (resource === "spare-bookings") {
    return { items: demoSpareHistory.get(id) ?? [] };
  }
  if (resource === "allocations") {
    return isDemoRecordId(id) ? { items: demoAllocationHistory.get(id) ?? [] } : undefined;
  }
  if (resource === "cut-offs") {
    return isDemoRecordId(id) ? { items: demoCutoffHistory.get(id) ?? [] } : undefined;
  }
  return { items: demoFieldHistory.get(id) ?? [] };
}

function destinationPools(id: string): unknown | undefined {
  if (!isDemoRecordId(id)) return undefined;
  const place = demoDestinations.find((item) => item.id === id);
  if (!place) return { items: [] };
  const pools = demoPools.filter((item) => item.destinationId === id);
  return {
    items: pools.map((pool) => ({
      id: pool.id,
      status: "active" as const,
      destinationCode: place.code,
      destinationName: place.name,
      country: place.country,
      portCode: place.portCode,
      portName: `${place.portName ?? place.name} · ${pool.month}`,
    })),
  };
}

function eligibleAllocations(id: string): DemoAllocation[] {
  const booking = demoActualBookings.find((item) => item.id === id);
  if (!booking || booking.status !== "active" || booking.allocationId) {
    return [];
  }
  return demoAllocations.filter((item) =>
    item.status === "confirmed"
    && !item.actualBookingId
    && item.containerType === booking.containerType
    && item.quantity === booking.quantity,
  );
}

function filterVessels(url: URL) {
  const carrierId = url.searchParams.get("carrierId") ?? "";
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  return filterStatus(demoVessels, url).filter((item) => {
    const text = `${item.code} ${item.name} ${item.carrier.code} ${item.carrier.name}`.toLowerCase();
    return (!carrierId || item.carrier.id === carrierId) && (!query || text.includes(query));
  });
}

function filterVoyages(url: URL) {
  const vesselId = url.searchParams.get("vesselId") ?? "";
  return filterStatus(demoVoyages, url).filter((item) => {
    const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const text = `${item.voyageNumber} ${item.vessel.name} ${item.vessel.code} ${item.vessel.carrier.name} ${item.vessel.carrier.code}`.toLowerCase();
    return (!vesselId || item.vessel.id === vesselId) && (!query || text.includes(query));
  });
}

function filterParties<T extends { code: string; companyName: string; status: string }>(items: T[], url: URL): T[] {
  return filterStatus(search(items, url, ["code", "companyName"]), url);
}

function filterContacts(url: URL) {
  const parentType = url.searchParams.get("parentType");
  const parentId = url.searchParams.get("parentId");
  const includeInactive = url.searchParams.get("includeInactive") === "true";
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  return demoContacts.filter((item) => {
    const text = `${item.contactName} ${item.email ?? ""}`.toLowerCase();
    return (!parentType || item.parentType === parentType)
      && (!parentId || item.parentId === parentId)
      && (includeInactive || item.status === "active")
      && (!query || text.includes(query));
  });
}

function filterFreight(url: URL) {
  const status = url.searchParams.get("status") ?? "";
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  return demoFreightBookings.filter((item) => {
    const text = `${item.bookingNumber} ${item.customerCode} ${item.customerCompanyName}`.toLowerCase();
    return (!status || item.status === status) && (!query || text.includes(query));
  });
}

function filterStatus<T extends { status: string }>(items: T[], url: URL): T[] {
  const status = url.searchParams.get("status") ?? "";
  return status ? items.filter((item) => item.status === status) : items;
}

function search<T extends object>(items: T[], url: URL, fields: string[]): T[] {
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  if (!query) return items;
  return items.filter((item) => fields.some((field) => String(readField(item, field) ?? "").toLowerCase().includes(query)));
}

function readField(item: object, field: string): unknown {
  return field in item ? (item as Record<string, unknown>)[field] : "";
}

function page<T>(items: T[], url: URL): { items: T[]; page: number; total: number } {
  const current = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  const limit = Math.max(1, Number(url.searchParams.get("limit") ?? "20") || 20);
  const start = (current - 1) * limit;
  return { items: items.slice(start, start + limit), page: current, total: items.length };
}
