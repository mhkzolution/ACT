export function quantitiesMatch(
  left: { containerType: string; quantity: number },
  right: { containerType: string; quantity: number },
): boolean {
  return left.containerType === right.containerType && left.quantity === right.quantity;
}

export function linkEligible(status: string, actualBookingId: string | null): boolean {
  return status === "confirmed" && actualBookingId === null;
}
