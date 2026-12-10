import { sqlite } from "@/db/client";
import { items, stockTransactions, locations } from "@/db/schema";
import { eq, and, gte, lte, desc, count, type SQL } from "drizzle-orm";
import type { Item, StockTransaction, StockTransactionType } from "@/db/schema";
import { countEq } from "@/lib/db/sqlite-first";

export interface ReportStats {
  totalItems: number;
  totalLocations: number;
  totalTransactions: number;
  totalStockValue: number;
  lowStockItems: number;
  outOfStockItems: number;
  transactionsByType: {
    stock_in: number;
    stock_out: number;
    adjust: number;
    move: number;
  };
  recentTransactions: Array<{
    id: number;
    transactionType: StockTransactionType;
    quantity: number;
    createdAt: Date;
    itemName: string | null;
  }>;
  topItemsByValue: Array<{
    id: number;
    name: string | null;
    sku: string | null;
    currentStock: number | null;
    price: number | null;
    totalValue: number;
  }>;
  stockByLocation: Array<{
    locationId: number | null;
    locationName: string | null;
    itemCount: number;
    totalStock: number;
    totalValue: number;
  }>;
  transactionsByDate: Array<{
    date: string;
    stock_in: number;
    stock_out: number;
    adjust: number;
    move: number;
  }>;
}

type ReportTypeCounts = {
  stock_in: number;
  stock_out: number;
  adjust: number;
  move: number;
};

type ItemWithLocationRow = {
  item: Item;
  locationName: string | null;
  locationId: number | null;
};

type LocationStockAccum = {
  locationName: string | null;
  itemCount: number;
  totalStock: number;
  totalValue: number;
};

function sqlCount(row: { count: number } | undefined): number {
  return row?.count || 0;
}

function itemStockValue(item: {
  currentStock: number | null;
  price: number | null;
}): number {
  return (item.currentStock || 0) * (item.price || 0);
}

function isLowStockItem(item: {
  currentStock: number | null;
  minimumStock: number | null;
}): boolean {
  if (item.currentStock === null) {
    return false;
  }
  if (item.minimumStock === null) {
    return false;
  }
  if (item.currentStock <= 0) {
    return false;
  }
  return item.currentStock <= item.minimumStock;
}

function isOutOfStockItem(item: { currentStock: number | null }): boolean {
  return item.currentStock === null || item.currentStock <= 0;
}

function computeItemStockCounts(allItems: Item[]): {
  totalStockValue: number;
  lowStockItems: number;
  outOfStockItems: number;
} {
  let totalStockValue = 0;
  let lowStockItems = 0;
  let outOfStockItems = 0;
  for (const item of allItems) {
    totalStockValue += itemStockValue(item);
    if (isLowStockItem(item)) {
      lowStockItems += 1;
    }
    if (isOutOfStockItem(item)) {
      outOfStockItems += 1;
    }
  }
  return { totalStockValue, lowStockItems, outOfStockItems };
}

function countTransactionsOfType(
  allTransactions: StockTransaction[],
  type: keyof ReportTypeCounts,
): number {
  let total = 0;
  for (const transaction of allTransactions) {
    if (transaction.transactionType === type) {
      total += 1;
    }
  }
  return total;
}

function groupTransactionsByType(
  allTransactions: StockTransaction[],
): ReportTypeCounts {
  return {
    stock_in: countTransactionsOfType(allTransactions, "stock_in"),
    stock_out: countTransactionsOfType(allTransactions, "stock_out"),
    adjust: countTransactionsOfType(allTransactions, "adjust"),
    move: countTransactionsOfType(allTransactions, "move"),
  };
}

function computeTopItemsByValue(
  allItems: Item[],
): ReportStats["topItemsByValue"] {
  return allItems
    .map((item) => ({
      id: item.id,
      name: item.name,
      sku: item.sku,
      currentStock: item.currentStock,
      price: item.price,
      totalValue: itemStockValue(item),
    }))
    .sort((a, b) => b.totalValue - a.totalValue)
    .slice(0, 10);
}

function emptyLocationStock(locationName: string | null): LocationStockAccum {
  return {
    locationName: locationName || null,
    itemCount: 0,
    totalStock: 0,
    totalValue: 0,
  };
}

function addToLocationStock(
  current: LocationStockAccum,
  item: Item,
): LocationStockAccum {
  const stock = item.currentStock || 0;
  const price = item.price || 0;
  return {
    locationName: current.locationName,
    itemCount: current.itemCount + 1,
    totalStock: current.totalStock + stock,
    totalValue: current.totalValue + stock * price,
  };
}

function groupStockByLocation(
  itemsWithLocations: ItemWithLocationRow[],
): ReportStats["stockByLocation"] {
  const stockByLocationMap = new Map<number | null, LocationStockAccum>();
  for (const row of itemsWithLocations) {
    const current =
      stockByLocationMap.get(row.locationId) ||
      emptyLocationStock(row.locationName);
    stockByLocationMap.set(
      row.locationId,
      addToLocationStock(current, row.item),
    );
  }
  return Array.from(stockByLocationMap.entries()).map(([locationId, data]) => ({
    locationId,
    locationName: data.locationName,
    itemCount: data.itemCount,
    totalStock: data.totalStock,
    totalValue: data.totalValue,
  }));
}

function emptyTypeCounts(): ReportTypeCounts {
  return {
    stock_in: 0,
    stock_out: 0,
    adjust: 0,
    move: 0,
  };
}

function isChartTransactionType(type: string): type is keyof ReportTypeCounts {
  return (
    type === "stock_in" ||
    type === "stock_out" ||
    type === "adjust" ||
    type === "move"
  );
}

function incrementDateTypeCount(
  transactionsByDateMap: Map<string, ReportTypeCounts>,
  date: string,
  type: string,
): void {
  const current = transactionsByDateMap.get(date) || emptyTypeCounts();
  if (!isChartTransactionType(type)) {
    return;
  }
  current[type] += 1;
  transactionsByDateMap.set(date, current);
}

function groupTransactionsByDate(
  recentTransactionsForChart: StockTransaction[],
): ReportStats["transactionsByDate"] {
  const transactionsByDateMap = new Map<string, ReportTypeCounts>();
  for (const transaction of recentTransactionsForChart) {
    const date = new Date(transaction.createdAt).toISOString().split("T")[0];
    incrementDateTypeCount(
      transactionsByDateMap,
      date,
      transaction.transactionType,
    );
  }
  return Array.from(transactionsByDateMap.entries())
    .map(([date, counts]) => ({
      date,
      ...counts,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function buildTransactionDateConditions(
  teamId: number,
  startDate?: Date,
  endDate?: Date,
): SQL[] {
  const transactionConditions: SQL[] = [eq(stockTransactions.teamId, teamId)];
  if (startDate) {
    transactionConditions.push(gte(stockTransactions.createdAt, startDate));
  }
  if (endDate) {
    transactionConditions.push(lte(stockTransactions.createdAt, endDate));
  }
  return transactionConditions;
}

async function fetchRecentTransactions(
  transactionConditions: SQL[],
): Promise<ReportStats["recentTransactions"]> {
  const recentTransactionsData = await sqlite
    .select({
      transaction: stockTransactions,
      itemName: items.name,
    })
    .from(stockTransactions)
    .leftJoin(items, eq(stockTransactions.itemId, items.id))
    .where(and(...transactionConditions))
    .orderBy(desc(stockTransactions.createdAt))
    .limit(10);

  return recentTransactionsData.map((row) => ({
    id: row.transaction.id,
    transactionType: row.transaction.transactionType,
    quantity: row.transaction.quantity,
    createdAt: row.transaction.createdAt,
    itemName: row.itemName,
  }));
}

async function fetchTeamItems(teamId: number): Promise<Item[]> {
  return sqlite.select().from(items).where(eq(items.teamId, teamId));
}

async function countTeamItems(teamId: number): Promise<number> {
  return countEq(items, items.teamId, teamId);
}

async function countTeamLocations(teamId: number): Promise<number> {
  return countEq(locations, locations.teamId, teamId);
}

async function countFilteredTransactions(
  transactionConditions: SQL[],
): Promise<number> {
  const [transactionCountResult] = await sqlite
    .select({ count: count() })
    .from(stockTransactions)
    .where(and(...transactionConditions));
  return sqlCount(transactionCountResult);
}

async function fetchFilteredTransactions(
  transactionConditions: SQL[],
): Promise<StockTransaction[]> {
  return sqlite
    .select()
    .from(stockTransactions)
    .where(and(...transactionConditions));
}

async function fetchItemsWithLocations(
  teamId: number,
): Promise<ItemWithLocationRow[]> {
  return sqlite
    .select({
      item: items,
      locationName: locations.name,
      locationId: locations.id,
    })
    .from(items)
    .leftJoin(locations, eq(items.locationId, locations.id))
    .where(eq(items.teamId, teamId));
}

async function fetchTransactionsLastThirtyDays(
  teamId: number,
): Promise<StockTransaction[]> {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  return sqlite
    .select()
    .from(stockTransactions)
    .where(
      and(
        eq(stockTransactions.teamId, teamId),
        gte(stockTransactions.createdAt, thirtyDaysAgo),
      ),
    )
    .orderBy(stockTransactions.createdAt);
}

/**
 * Get comprehensive report statistics for a team
 */
export async function getTeamReportStats(
  teamId: number,
  startDate?: Date,
  endDate?: Date,
): Promise<ReportStats> {
  const transactionConditions = buildTransactionDateConditions(
    teamId,
    startDate,
    endDate,
  );
  const allItems = await fetchTeamItems(teamId);
  const totalItems = await countTeamItems(teamId);
  const totalLocations = await countTeamLocations(teamId);
  const totalTransactions = await countFilteredTransactions(
    transactionConditions,
  );
  const { totalStockValue, lowStockItems, outOfStockItems } =
    computeItemStockCounts(allItems);
  const allTransactions = await fetchFilteredTransactions(
    transactionConditions,
  );
  const recentTransactions = await fetchRecentTransactions(
    transactionConditions,
  );
  const itemsWithLocations = await fetchItemsWithLocations(teamId);
  const recentTransactionsForChart =
    await fetchTransactionsLastThirtyDays(teamId);

  return {
    totalItems,
    totalLocations,
    totalTransactions,
    totalStockValue,
    lowStockItems,
    outOfStockItems,
    transactionsByType: groupTransactionsByType(allTransactions),
    recentTransactions,
    topItemsByValue: computeTopItemsByValue(allItems),
    stockByLocation: groupStockByLocation(itemsWithLocations),
    transactionsByDate: groupTransactionsByDate(recentTransactionsForChart),
  };
}
