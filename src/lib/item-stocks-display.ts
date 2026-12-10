import type {
  LocationBalanceItem,
  LocationBalanceLocation,
  ReportLocationStockRow,
} from "@/lib/stock-by-location-ledger";

export type ItemStockBalanceRow = {
  itemId: number;
  locationId: number;
  quantity: number;
};

function hasPositiveStockQuantity(quantity: number): boolean {
  return (quantity || 0) > 0;
}

function stocksForItem(
  byItem: Map<number, ItemStockBalanceRow[]>,
  itemId: number
): ItemStockBalanceRow[] {
  return byItem.get(itemId) ?? [];
}

function groupPositiveStocksByItem(
  stocks: ItemStockBalanceRow[]
): Map<number, ItemStockBalanceRow[]> {
  const byItem = new Map<number, ItemStockBalanceRow[]>();
  for (const stock of stocks) {
    if (!hasPositiveStockQuantity(stock.quantity)) {
      continue;
    }
    const list = stocksForItem(byItem, stock.itemId);
    list.push(stock);
    byItem.set(stock.itemId, list);
  }
  return byItem;
}

function catalogFallbackLocationName<T extends LocationBalanceItem>(
  item: T,
  locationNames: Map<number, string>
): string | null {
  if (item.locationId == null) {
    return null;
  }
  return locationNames.get(item.locationId) ?? item.locationName ?? null;
}

function catalogItemWithoutBins<T extends LocationBalanceItem>(
  item: T,
  locationNames: Map<number, string>
): T[] {
  return [
    {
      ...item,
      locationName: catalogFallbackLocationName(item, locationNames),
    },
  ];
}

function itemRowsFromStockBins<T extends LocationBalanceItem>(
  item: T,
  rows: ItemStockBalanceRow[],
  locationNames: Map<number, string>
): T[] {
  return rows.map((row) => ({
    ...item,
    currentStock: row.quantity,
    locationId: row.locationId,
    locationName: locationNames.get(row.locationId) ?? null,
  }));
}

function expandItemLocationRows<T extends LocationBalanceItem>(
  item: T,
  rows: ItemStockBalanceRow[],
  locationNames: Map<number, string>
): T[] {
  if (rows.length === 0) {
    return catalogItemWithoutBins(item, locationNames);
  }
  return itemRowsFromStockBins(item, rows, locationNames);
}

export function itemsWithLocationBalancesFromStocks<
  T extends LocationBalanceItem,
>(
  items: T[],
  stocks: ItemStockBalanceRow[],
  locations: LocationBalanceLocation[]
): T[] {
  const locationNames = new Map(
    locations.map((location) => [location.id, location.name])
  );
  const byItem = groupPositiveStocksByItem(stocks);
  return items.flatMap((item) =>
    expandItemLocationRows(item, stocksForItem(byItem, item.id), locationNames)
  );
}

export function uniqueCatalogItems<
  T extends { id: number; currentStock: number | null },
>(items: T[]): T[] {
  const byId = new Map<number, T>();
  for (const item of items) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, { ...item });
      continue;
    }
    existing.currentStock =
      (existing.currentStock || 0) + (item.currentStock || 0);
  }
  return [...byId.values()];
}

export function reportStockByLocationFromStocks(
  items: LocationBalanceItem[],
  stocks: ItemStockBalanceRow[],
  locations: LocationBalanceLocation[]
): ReportLocationStockRow[] {
  const rows = itemsWithLocationBalancesFromStocks(items, stocks, locations);
  const aggregated = new Map<number | null, ReportLocationStockRow>();

  for (const row of rows) {
    const current = aggregated.get(row.locationId) ?? {
      locationId: row.locationId,
      locationName: row.locationName ?? null,
      itemCount: 0,
      totalStock: 0,
      totalValue: 0,
    };
    current.itemCount += 1;
    current.totalStock += row.currentStock || 0;
    current.totalValue += (row.currentStock || 0) * (row.price || 0);
    aggregated.set(row.locationId, current);
  }

  return [...aggregated.values()];
}
