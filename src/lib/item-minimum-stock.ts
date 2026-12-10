import {
  formatStockBoundInput,
  parseNonNegativeStockBound,
} from "@/lib/item-stock-bound";

export type ParsedMinimumStock =
  | { ok: true; value: number }
  | { ok: false };

export type ItemStockBadgeTone = "out" | "low" | "ok";

export function parseMinimumStockInput(raw: string): ParsedMinimumStock {
  const parsed = parseNonNegativeStockBound(raw);
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, value: parsed.value ?? 0 };
}

export function formatMinimumStockInput(value: number | null | undefined): string {
  return formatStockBoundInput(value, true);
}

export function crossedMinimumStockThreshold(params: {
  previousStock: number;
  nextStock: number;
  minimumStock: number | null | undefined;
}): boolean {
  const minimumStock = params.minimumStock ?? 0;
  if (minimumStock <= 0) {
    return false;
  }

  return params.previousStock > minimumStock && params.nextStock <= minimumStock;
}

export function getItemStockBadgeTone(params: {
  currentStock: number | null | undefined;
  minimumStock: number | null | undefined;
}): ItemStockBadgeTone {
  const currentStock = params.currentStock ?? 0;
  const minimumStock = params.minimumStock ?? 0;
  if (currentStock === 0) {
    return "out";
  }
  if (minimumStock > 0 && currentStock <= minimumStock) {
    return "low";
  }
  return "ok";
}
