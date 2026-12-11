import { describe, expect, it } from "vitest";
import { breadcrumbs, navigationFor, permits, type PermissionMap } from "./navigation";

const readMaster: PermissionMap = {
  "customer.view": "view",
  "shipper.view": "view",
  "consignee.view": "view",
  "contact.view": "view",
  "destination.view": "view",
  "carrier.view": "view",
  "vessel.view": "view",
  "voyage.view": "view",
  "booking.view": "view",
  "spare_space.view": "view",
};

const cs: PermissionMap = {
  ...readMaster,
  "customer.view": "manage",
  "booking.view": "manage",
  "booking.update": "manage",
  "spare_space.view": "manage",
  "spare_space.update": "manage",
  "voyage.view": "manage",
  "voyage.create_update": "manage",
  "cutoff.create": "manage",
};

function labels(permissions: PermissionMap): string[] {
  return navigationFor(permissions).flatMap((group) => group.items.map((item) => item.label));
}

function hrefs(permissions: PermissionMap): string[] {
  return navigationFor(permissions).flatMap((group) => group.items.map((item) => item.href));
}

describe("application navigation", () => {
  it("shows master data, freight booking, cut-off, spare space, and actual booking for CS", () => {
    expect(labels(cs)).toEqual([
      "Customers",
      "Shippers",
      "Consignees",
      "Contacts",
      "Destinations",
      "Carriers",
      "Vessels",
      "Voyages",
      "Freight Booking",
      "Cut-off",
      "Monthly pools",
      "Spare bookings",
      "Actual bookings",
      "New actual booking",
    ]);
    expect(hrefs(cs)).toContain("/voyages");
    expect(hrefs(cs)).toContain("/freight-bookings");
    expect(hrefs(cs)).toContain("/actual-bookings/new");
  });

  it("keeps DOC on read routes and hides write links", () => {
    const links = hrefs(readMaster);
    expect(labels(readMaster)).toContain("Monthly pools");
    expect(labels(readMaster)).toContain("Freight Booking");
    expect(labels(readMaster)).toContain("Cut-off");
    expect(labels(readMaster)).not.toContain("New actual booking");
    expect(links.some((href) => href.endsWith("/new"))).toBe(false);
    expect(links).not.toContain("/destinations/new");
    expect(links).not.toContain("/monthly-pools/new");
    expect(links).not.toContain("/spare-bookings/new");
  });

  it("shows Tracking only when tracking.view is granted", () => {
    expect(labels({ "tracking.view": "view" })).toContain("Tracking");
    expect(hrefs({ "tracking.view": "view" })).toContain("/tracking");
    expect(hrefs({ "tracking.view": "manage" })).toContain("/tracking");
    expect(labels(cs)).not.toContain("Tracking");
    expect(hrefs({ "booking.view": "manage" })).not.toContain("/tracking");
    expect(hrefs({ "tracking.view": "deny" })).not.toContain("/tracking");
  });

  it("shows Tracking for SUPER_ADMIN when tracking.view is missing or deny", () => {
    expect(navigationFor({}, "SUPER_ADMIN").flatMap((group) => group.items.map((item) => item.href))).toContain("/tracking");
    expect(
      navigationFor({ "tracking.view": "deny" }, "SUPER_ADMIN").flatMap((group) => group.items.map((item) => item.href)),
    ).toContain("/tracking");
  });

  it("shows User Management only when users.manage is granted", () => {
    expect(labels({ "users.manage": "manage" })).toContain("User Management");
    expect(hrefs({ "users.manage": "manage" })).toContain("/users");
    expect(labels(cs)).not.toContain("User Management");
    expect(hrefs({ "users.manage": "view" })).not.toContain("/users");
    expect(hrefs({ "users.manage": "deny" })).not.toContain("/users");
  });

  it("shows User Management for SUPER_ADMIN when users.manage is missing or deny", () => {
    expect(navigationFor({}, "SUPER_ADMIN").flatMap((group) => group.items.map((item) => item.label))).toContain(
      "User Management",
    );
    expect(
      navigationFor({ "users.manage": "deny" }, "SUPER_ADMIN").flatMap((group) => group.items.map((item) => item.href)),
    ).toContain("/users");
  });

  it("allows SUPER_ADMIN history keys when the stored effect is deny or missing", () => {
    for (const key of ["customer_history.view", "shipper_history.view", "consignee_history.view", "contact_history.view"]) {
      expect(permits("SUPER_ADMIN", { [key]: "deny" }, key, "view")).toBe(true);
      expect(permits("SUPER_ADMIN", {}, key, "view")).toBe(true);
      expect(permits("ADMIN", { [key]: "deny" }, key, "view")).toBe(false);
      expect(permits(undefined, { [key]: "view" }, key, "view")).toBe(true);
      expect(permits(undefined, {}, key, "view")).toBe(false);
    }
  });

  it("does not treat navigation as authorization for a missing permission", () => {
    expect(hrefs({})).toEqual([]);
    expect(hrefs({ "booking.update": "deny" })).not.toContain("/actual-bookings/new");
  });

  it("builds breadcrumbs for an existing detail route", () => {
    expect(breadcrumbs("/destinations/10000000-0000-4000-8000-000000000099")).toEqual([
      { href: "/", label: "Home" },
      { href: "/destinations", label: "Destinations" },
      { href: "/destinations/10000000-0000-4000-8000-000000000099", label: "Detail" },
    ]);
  });
});
