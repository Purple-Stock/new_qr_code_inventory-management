import {
  formatStockBoundInput,
  parseNonNegativeStockBound,
} from "@/lib/item-stock-bound";

export type ParsedMaximumStock =
  | { ok: true; value: number | null }
  | { ok: false };

export function parseMaximumStockInput(raw: string): ParsedMaximumStock {
  return parseNonNegativeStockBound(raw);
}

export function formatMaximumStockInput(value: number | null | undefined): string {
  return formatStockBoundInput(value, false);
}
