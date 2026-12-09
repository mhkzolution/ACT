export const CONTAINER_TYPES = ["20GP", "40DC", "40HC"] as const;

export type ContainerType = (typeof CONTAINER_TYPES)[number];

const TYPE_ORDER = new Map(CONTAINER_TYPES.map((type, index) => [type, index]));

export function isContainerType(value: string): value is ContainerType {
  return TYPE_ORDER.has(value as ContainerType);
}

export function parseMonth(value: string): Date | null {
  if (!/^\d{4}-\d{2}$/.test(value)) {
    return null;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  if (month < 1 || month > 12) {
    return null;
  }
  return new Date(Date.UTC(year, month - 1, 1));
}

export function formatMonth(value: Date): string {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function agreedByType(
  rows: readonly { containerType: string; agreedQuantity: number }[],
): Record<ContainerType, number> {
  const agreed: Record<ContainerType, number> = { "20GP": 0, "40DC": 0, "40HC": 0 };
  for (const row of rows) {
    if (isContainerType(row.containerType)) {
      agreed[row.containerType] = row.agreedQuantity;
    }
  }
  return agreed;
}

export function availableQuantity(agreed: number, reserved: number, confirmed: number): number {
  return agreed - reserved - confirmed;
}

export function agreedChangeAllowed(nextAgreed: number, active: number): boolean {
  return Number.isInteger(nextAgreed) && nextAgreed >= 0 && nextAgreed >= active;
}

export function sortByContainerType<T extends { containerType: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((left, right) => {
    const leftOrder = TYPE_ORDER.get(left.containerType as ContainerType) ?? 99;
    const rightOrder = TYPE_ORDER.get(right.containerType as ContainerType) ?? 99;
    return leftOrder - rightOrder;
  });
}
