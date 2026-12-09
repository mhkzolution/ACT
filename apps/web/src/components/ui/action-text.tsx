import { Check, Pencil, Plus, RefreshCw, Save, Trash2, Unlock, X, type LucideIcon } from "lucide-react";

const icons = {
  save: Save,
  create: Plus,
  retry: RefreshCw,
  edit: Pencil,
  confirm: Check,
  cancel: X,
  delete: Trash2,
  release: Unlock,
} as const satisfies Record<string, LucideIcon>;

export function ActionText({ icon, children }: { icon: keyof typeof icons; children: string }) {
  const Icon = icons[icon];
  return (
    <>
      <Icon aria-hidden="true" size={16} strokeWidth={1.75} />
      {children}
    </>
  );
}
