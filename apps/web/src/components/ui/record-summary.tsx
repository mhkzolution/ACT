import { ArrowLeft, Plus, RefreshCw, RotateCcw } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export function SummaryGrid({ items }: { items: Array<{ label: string; value: string | number }> }) {
  if (items.length === 0) {
    return null;
  }
  return (
    <div className="summary-grid">
      {items.map((item) => (
        <div key={item.label} className="summary-card">
          <p className="summary-label">{item.label}</p>
          <p className="summary-value">{item.value}</p>
        </div>
      ))}
    </div>
  );
}

export function RefreshButton({ onClick, pending = false }: { onClick: () => void; pending?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={pending}>
      <RefreshCw aria-hidden="true" size={16} strokeWidth={1.75} />
      {pending ? "Refreshing" : "Refresh"}
    </button>
  );
}

export function BackLink({ href }: { href: string }) {
  return (
    <Link href={href}>
      <ArrowLeft aria-hidden="true" size={16} strokeWidth={1.75} />
      Back to list
    </Link>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link className="btn-primary" href={href}>
      <Plus aria-hidden="true" size={16} strokeWidth={1.75} />
      {children}
    </Link>
  );
}

export function ResetButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}>
      <RotateCcw aria-hidden="true" size={16} strokeWidth={1.75} />
      Reset
    </button>
  );
}

export function SectionBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="detail-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
