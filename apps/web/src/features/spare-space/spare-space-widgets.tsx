import { Badge } from "@/components/ui/badge";
import { createDataColumns, DataTable } from "@/components/ui/data-table";

export type QuantityRow = {
  containerType: string;
  agreedQuantity: number;
  reservedQuantity: number;
  confirmedQuantity: number;
  availableQuantity: number;
};

const STATUS_LABEL: Record<string, string> = {
  reserved: "Reserved",
  confirmed: "Confirmed",
  released: "Released",
  cancelled: "Cancelled",
  active: "Active",
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

export function StatusMark({ status }: { status: string }) {
  const label = statusLabel(status);
  const variant = status === "cancelled"
    ? "destructive"
    : status === "reserved"
      ? "warning"
      : status === "confirmed" || status === "active"
        ? "success"
        : "neutral";
  return <Badge variant={variant}>{label}</Badge>;
}

const quantityHelper = createDataColumns<QuantityRow>();
const quantityColumns = quantityHelper.columns([
  quantityHelper.accessor("containerType", { header: "Container" }),
  quantityHelper.accessor("agreedQuantity", {
    header: "Agreed",
    cell: (info) => <span className="qty qty-agreed">{info.getValue()}</span>,
  }),
  quantityHelper.accessor("reservedQuantity", {
    header: "Reserved",
    cell: (info) => <span className="qty qty-reserved">{info.getValue()}</span>,
  }),
  quantityHelper.accessor("confirmedQuantity", {
    header: "Confirmed",
    cell: (info) => <span className="qty qty-confirmed">{info.getValue()}</span>,
  }),
  quantityHelper.accessor("availableQuantity", {
    header: "Available",
    cell: (info) => <span className="qty qty-available">{info.getValue()}</span>,
  }),
]);

export function QuantityTable({ quantities }: { quantities: QuantityRow[] | undefined }) {
  if (!quantities || quantities.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
    <DataTable
      columns={quantityColumns}
      data={quantities}
      label="Quantity breakdown"
      minWidth="32rem"
      rowHeaderId="containerType"
      getRowId={(row) => row.containerType}
      caption="Agreed, reserved, confirmed, and available. Available is agreed minus reserved minus confirmed."
    />
    <p className="qty-legend">
      <span className="qty qty-agreed">Agreed</span>
      {" · "}
      <span className="qty qty-reserved">Reserved</span>
      {" · "}
      <span className="qty qty-confirmed">Confirmed</span>
      {" · "}
      <span className="qty qty-available">Available</span>
    </p>
    </div>
  );
}
