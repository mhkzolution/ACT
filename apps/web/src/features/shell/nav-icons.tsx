import {
  Anchor,
  Boxes,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  Contact,
  FileText,
  MapPin,
  Package,
  Plus,
  Radar,
  Route,
  Ship,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  "/customers": Users,
  "/shippers": Package,
  "/consignees": Building2,
  "/contacts": Contact,
  "/destinations": MapPin,
  "/carriers": Ship,
  "/vessels": Anchor,
  "/voyages": Route,
  "/freight-bookings": FileText,
  "/tracking": Radar,
  "/monthly-pools": CalendarDays,
  "/spare-bookings": Boxes,
  "/actual-bookings": ClipboardCheck,
  "/actual-bookings/new": Plus,
  "/users": UserCog,
};

export function NavIcon({ href, label }: { href: string; label: string }) {
  const Icon = label === "Cut-off" ? Clock3 : ICONS[href] ?? FileText;
  return <Icon aria-hidden="true" size={16} strokeWidth={1.75} />;
}
