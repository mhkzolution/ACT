export const CUTOFF_TYPES = ["cy", "si_esi", "vgm"] as const;
export const ASSIGNED_SOURCE = "manual" as const;

export type CutoffType = (typeof CUTOFF_TYPES)[number];

export type CutoffFields = {
  cutoffType: CutoffType;
  cutoffAt: string;
};

export type FieldChange = {
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
};

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

export function parseCutoffInstant(value: string): string | null {
  if (!INSTANT.test(value)) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

export function mutationAllowed(status: string): boolean {
  return status === "active";
}

export function createChanges(next: CutoffFields): FieldChange[] {
  return [
    { fieldName: "cutoffType", previousValue: null, newValue: next.cutoffType },
    { fieldName: "cutoffAt", previousValue: null, newValue: next.cutoffAt },
  ];
}

export function updateChanges(current: CutoffFields, next: CutoffFields): FieldChange[] {
  const changes: FieldChange[] = [];
  if (current.cutoffType !== next.cutoffType) {
    changes.push({ fieldName: "cutoffType", previousValue: current.cutoffType, newValue: next.cutoffType });
  }
  if (current.cutoffAt !== next.cutoffAt) {
    changes.push({ fieldName: "cutoffAt", previousValue: current.cutoffAt, newValue: next.cutoffAt });
  }
  return changes;
}

export function deleteChanges(current: CutoffFields, deletedAt: string): FieldChange[] {
  return [
    { fieldName: "cutoffType", previousValue: current.cutoffType, newValue: null },
    { fieldName: "cutoffAt", previousValue: current.cutoffAt, newValue: null },
    { fieldName: "deletedAt", previousValue: null, newValue: deletedAt },
  ];
}
