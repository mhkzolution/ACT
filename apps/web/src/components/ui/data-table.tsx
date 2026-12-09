"use client";

import {
  createColumnHelper,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from "@tanstack/react-table";
import { useRef } from "react";

export const dataTableFeatures = tableFeatures({});

export function createDataColumns<T extends RowData>() {
  return createColumnHelper<typeof dataTableFeatures, T>();
}

export function DataTable<T extends RowData>({
  columns,
  data,
  caption,
  label,
  minWidth,
  getRowId,
  rowHeaderId,
}: {
  columns: ReadonlyArray<ColumnDef<typeof dataTableFeatures, T, unknown>>;
  data: readonly T[] | undefined;
  caption?: string;
  label?: string;
  minWidth?: string;
  getRowId?: (originalRow: T, index: number) => string;
  rowHeaderId?: string;
}) {
  const empty = useRef<T[]>([]).current;
  const rows = (data ?? empty) as T[];
  const table = useTable({
    features: dataTableFeatures,
    columns,
    data: rows,
    getRowId,
  });

  return (
    <div className="data-table-wrap">
      <table
        aria-label={label}
        className="data-table"
        style={minWidth ? { minWidth } : undefined}
      >
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th key={header.id}>
                  {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getAllCells().map((cell) =>
                cell.column.id === rowHeaderId ? (
                  <th key={cell.id} scope="row">
                    <table.FlexRender cell={cell} />
                  </th>
                ) : (
                  <td key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
