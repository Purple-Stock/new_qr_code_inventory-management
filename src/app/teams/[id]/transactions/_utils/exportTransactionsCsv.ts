import type { TransactionWithDetails } from "../_types";

export type TransactionCsvHeaders = {
  date: string;
  type: string;
  item: string;
  quantity: string;
  notes: string;
};

export type TransactionCsvTypeLabels = {
  stock_in: string;
  stock_out: string;
  adjust: string;
  move: string;
  count: string;
};

function escapeCsvField(value: string | number | null | undefined): string {
  if (value == null) return "";
  const s = String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function transactionsToCsv(
  transactions: TransactionWithDetails[],
  headers: TransactionCsvHeaders,
  typeLabels: TransactionCsvTypeLabels
): string {
  const headerRow = [
    escapeCsvField(headers.date),
    escapeCsvField(headers.type),
    escapeCsvField(headers.item),
    escapeCsvField(headers.quantity),
    escapeCsvField(headers.notes),
  ].join(",");
  const rows = transactions.map((transaction) =>
    [
      escapeCsvField(transaction.createdAt),
      escapeCsvField(typeLabels[transaction.transactionType] ?? transaction.transactionType),
      escapeCsvField(transaction.item?.name),
      escapeCsvField(transaction.quantity),
      escapeCsvField(transaction.notes),
    ].join(",")
  );
  return [headerRow, ...rows].join("\n");
}

export function downloadCsv(csv: string, filename: string): void {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
