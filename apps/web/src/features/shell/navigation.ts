export type PermissionEffect = "manage" | "view" | "deny";
export type PermissionMap = Record<string, PermissionEffect | undefined>;

export type NavItem = {
  href: string;
  label: string;
  note?: string;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

const MASTER_DATA: Array<{ key: string; href: string; label: string }> = [
  { key: "customer.view", href: "/customers", label: "Customers" },
  { key: "shipper.view", href: "/shippers", label: "Shippers" },
  { key: "consignee.view", href: "/consignees", label: "Consignees" },
  { key: "contact.view", href: "/contacts", label: "Contacts" },
  { key: "destination.view", href: "/destinations", label: "Destinations" },
  { key: "carrier.view", href: "/carriers", label: "Carriers" },
  { key: "vessel.view", href: "/vessels", label: "Vessels" },
  { key: "voyage.view", href: "/voyages", label: "Voyages" },
];

export function permits(
  role: string | undefined,
  permissions: PermissionMap,
  key: string,
  required: "view" | "manage",
): boolean {
  if (role === "SUPER_ADMIN") {
    return true;
  }
  const effect = permissions[key];
  if (required === "view") {
    return effect === "view" || effect === "manage";
  }
  return effect === "manage";
}

function canRead(role: string | undefined, permissions: PermissionMap, key: string): boolean {
  return permits(role, permissions, key, "view");
}

export function navigationFor(permissions: PermissionMap, role?: string): NavGroup[] {
  const groups: NavGroup[] = [];
  const master = MASTER_DATA.filter((item) => canRead(role, permissions, item.key)).map((item) => ({
    href: item.href,
    label: item.label,
  }));
  if (master.length > 0) {
    groups.push({ label: "Master Data", items: master });
  }

  const operations: NavItem[] = [];
  if (canRead(role, permissions, "booking.view")) {
    operations.push({
      href: "/freight-bookings",
      label: "Freight Booking",
    });
  }
  if (canRead(role, permissions, "tracking.view")) {
    operations.push({
      href: "/tracking",
      label: "Tracking",
    });
    operations.push({
      href: "/tracking/notifications",
      label: "Tracking notifications",
    });
  }
  if (permits(role, permissions, "notification_settings.manage", "manage")) {
    operations.push({
      href: "/tracking/email-settings",
      label: "Tracking email",
    });
  }
  if (canRead(role, permissions, "voyage.view")) {
    operations.push({
      href: "/voyages",
      label: "Cut-off",
      note: "Opens Voyages. Cut-off records are on each voyage.",
    });
  }
  if (operations.length > 0) {
    groups.push({ label: "Operations", items: operations });
  }

  const spare: NavItem[] = [];
  if (canRead(role, permissions, "spare_space.view")) {
    spare.push({ href: "/monthly-pools", label: "Monthly pools" });
    spare.push({ href: "/spare-bookings", label: "Spare bookings" });
    spare.push({ href: "/actual-bookings", label: "Actual bookings" });
  }
  if (permits(role, permissions, "booking.update", "manage")) {
    spare.push({ href: "/actual-bookings/new", label: "New actual booking" });
  }
  if (spare.length > 0) {
    groups.push({ label: "Spare Space", items: spare });
  }

  if (permits(role, permissions, "users.manage", "manage")) {
    groups.push({
      label: "Administration",
      items: [{ href: "/users", label: "User Management" }],
    });
  }

  return groups;
}

const CRUMB_LABELS: Record<string, string> = {
  customers: "Customers",
  shippers: "Shippers",
  consignees: "Consignees",
  contacts: "Contacts",
  destinations: "Destinations",
  carriers: "Carriers",
  vessels: "Vessels",
  voyages: "Voyages",
  "monthly-pools": "Monthly pools",
  "spare-bookings": "Spare bookings",
  "actual-bookings": "Actual bookings",
  "freight-bookings": "Freight Booking",
  tracking: "Tracking",
  notifications: "Notifications",
  "email-settings": "Email settings",
  users: "User Management",
  login: "Sign in",
  new: "New",
};

export type Crumb = { href: string; label: string };

export function breadcrumbs(pathname: string): Crumb[] {
  if (pathname === "/") {
    return [{ href: "/", label: "Home" }];
  }
  const crumbs: Crumb[] = [{ href: "/", label: "Home" }];
  const parts = pathname.split("/").filter(Boolean);
  let href = "";
  for (const part of parts) {
    href += `/${part}`;
    crumbs.push({
      href,
      label: CRUMB_LABELS[part] ?? (isUuid(part) ? "Detail" : part),
    });
  }
  return crumbs;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
