export type BookingEtaCompleteness = "Incomplete" | "Unknown" | null;

export type BookingEta = {
  eta: string | null;
  completeness: BookingEtaCompleteness;
};

export function deriveBookingEta(etas: Array<Date | null>): BookingEta {
  const present = etas.filter((eta): eta is Date => eta !== null);
  if (present.length === 0) {
    return { eta: null, completeness: "Unknown" };
  }
  const latest = present.reduce((current, eta) => (eta > current ? eta : current));
  return {
    eta: latest.toISOString(),
    completeness: present.length === etas.length ? null : "Incomplete",
  };
}
