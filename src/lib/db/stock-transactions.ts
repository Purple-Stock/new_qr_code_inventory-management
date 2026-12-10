import { randomUUID } from "crypto";
import { sqlite } from "@/db/client";
import { stockTransactions, items, users, locations, teams } from "@/db/schema";
import { eq, desc, and, inArray } from "drizzle-orm";
import { hasAffectedRows } from "./mutation-result";
import { ItemNotAtSourceLocationError } from "./item-not-at-source-location-error";
import { ItemMaximumStockExceededError } from "./item-stock-conflict-errors";
import {
  addItemStockDelta,
  itemStockQuantityAt,
  listItemStocks,
  materializeItemStocksIfEmpty,
  rebuildItemStocksFromLedger,
  setItemStockAtLocation,
  syncItemCatalogFromStocks,
} from "./item-stocks";
import type {
  Item,
  Location,
  StockTransaction,
  StockTransactionType,
  StockTransactionDestinationKind,
} from "@/db/schema";

type TransactionExecutor = Parameters<typeof sqlite.transaction>[0] extends (
  tx: infer T,
) => Promise<unknown>
  ? T
  : typeof sqlite;

type CreateStockTransactionInput = {
  itemId: number;
  teamId: number;
  transactionType: StockTransactionType;
  quantity: number;
  notes?: string | null;
  userId: number;
  sourceLocationId?: number | null;
  destinationLocationId?: number | null;
  destinationKind?: StockTransactionDestinationKind | null;
  destinationLabel?: string | null;
  counterpartyTeamId?: number | null;
  linkedTransactionId?: number | null;
  transferGroupId?: string | null;
  destinationTeamId?: number | null;
};

type InterTeamTransferInput = {
  sourceItemId: number;
  sourceTeamId: number;
  destinationTeamId: number;
  quantity: number;
  notes: string | null;
  userId: number;
  sourceLocationId: number | null;
  transferGroupId?: string | null;
};

type TeamRow = typeof teams.$inferSelect;

async function getLocationNameById(
  tx: TransactionExecutor,
  locationId: number | null,
): Promise<string | null> {
  if (locationId == null) {
    return null;
  }

  const [location] = await tx
    .select({ name: locations.name })
    .from(locations)
    .where(eq(locations.id, locationId))
    .limit(1);

  return location?.name ?? null;
}

async function actualStockLocationName(
  tx: TransactionExecutor,
  itemId: number,
  fallbackLocationId: number | null,
): Promise<string | null> {
  const rows = await listItemStocks(tx, itemId);
  const held = rows.find((row) => (row.quantity || 0) > 0);
  return getLocationNameById(tx, held?.locationId ?? fallbackLocationId);
}

async function assertItemIsAtSourceLocation(
  tx: TransactionExecutor,
  item: {
    id: number;
    name: string | null;
    locationId: number | null;
  },
  sourceLocationId: number | null,
  quantity: number,
): Promise<number> {
  const atSource = await itemStockQuantityAt(tx, item.id, sourceLocationId);
  if (atSource >= quantity) {
    return atSource;
  }

  if (atSource > 0) {
    throw new Error("Insufficient stock for stock out");
  }

  const [claimedSourceName, actualLocationName] = await Promise.all([
    getLocationNameById(tx, sourceLocationId),
    actualStockLocationName(tx, item.id, item.locationId),
  ]);

  throw new ItemNotAtSourceLocationError({
    itemName: item.name,
    claimedSourceName,
    actualLocationName,
  });
}

function resolveLedgerLocations(
  item: { locationId: number | null },
  data: {
    transactionType: StockTransactionType;
    sourceLocationId?: number | null;
    destinationLocationId?: number | null;
  },
): { sourceLocationId: number | null; destinationLocationId: number | null } {
  const destinationLocationId = data.destinationLocationId ?? item.locationId;
  if (data.sourceLocationId != null) {
    return { sourceLocationId: data.sourceLocationId, destinationLocationId };
  }
  if (data.transactionType === "stock_out") {
    return {
      sourceLocationId: data.destinationLocationId ?? item.locationId,
      destinationLocationId,
    };
  }
  return { sourceLocationId: null, destinationLocationId };
}

async function applyMoveLedger(
  tx: TransactionExecutor,
  item: typeof items.$inferSelect,
  data: {
    quantity: number;
    sourceLocationId?: number | null;
    destinationLocationId?: number | null;
  },
): Promise<void> {
  const sourceLocationId = data.sourceLocationId ?? null;
  await assertItemIsAtSourceLocation(tx, item, sourceLocationId, data.quantity);
  await addItemStockDelta(tx, item.id, sourceLocationId, -data.quantity);
  await addItemStockDelta(
    tx,
    item.id,
    data.destinationLocationId ?? null,
    data.quantity,
  );
}

async function applyLedgerChangeForType(
  tx: TransactionExecutor,
  item: typeof items.$inferSelect,
  data: {
    transactionType: StockTransactionType;
    quantity: number;
    sourceLocationId?: number | null;
    destinationLocationId?: number | null;
  },
): Promise<void> {
  const { sourceLocationId, destinationLocationId } = resolveLedgerLocations(
    item,
    data,
  );

  if (data.transactionType === "stock_in") {
    await addItemStockDelta(tx, item.id, destinationLocationId, data.quantity);
    return;
  }
  if (data.transactionType === "stock_out") {
    await assertItemIsAtSourceLocation(
      tx,
      item,
      sourceLocationId,
      data.quantity,
    );
    await addItemStockDelta(tx, item.id, sourceLocationId, -data.quantity);
    return;
  }
  if (data.transactionType === "adjust" || data.transactionType === "count") {
    await setItemStockAtLocation(
      tx,
      item.id,
      destinationLocationId,
      data.quantity,
    );
    return;
  }
  if (data.transactionType === "move") {
    await applyMoveLedger(tx, item, data);
  }
}

function assertMaximumStockNotExceeded(
  item: {
    name: string | null;
    currentStock: number | null;
    maximumStock: number | null;
  },
  newStock: number,
): void {
  if (item.maximumStock == null || newStock <= item.maximumStock) {
    return;
  }

  throw new ItemMaximumStockExceededError({
    itemName: item.name,
    maximumStock: item.maximumStock,
    currentStock: item.currentStock || 0,
  });
}

function orNullText(value: string | null | undefined): string | null {
  return value || null;
}

function orNullId(value: number | null | undefined): number | null {
  return value || null;
}

function coalesceNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function sumBinQuantities(bins: Array<{ quantity: number | null }>): number {
  return bins.reduce((total, row) => total + (row.quantity || 0), 0);
}

function toStockTransactionInsertValues(data: CreateStockTransactionInput) {
  return {
    itemId: data.itemId,
    teamId: data.teamId,
    transactionType: data.transactionType,
    quantity: data.quantity,
    notes: orNullText(data.notes),
    userId: data.userId,
    sourceLocationId: orNullId(data.sourceLocationId),
    destinationLocationId: orNullId(data.destinationLocationId),
    destinationKind: coalesceNull(data.destinationKind),
    destinationLabel: coalesceNull(data.destinationLabel),
    counterpartyTeamId: coalesceNull(data.counterpartyTeamId),
    linkedTransactionId: coalesceNull(data.linkedTransactionId),
    transferGroupId: coalesceNull(data.transferGroupId),
  };
}

async function loadItemForTeam(
  tx: TransactionExecutor,
  itemId: number,
  teamId: number,
): Promise<Item> {
  const [item] = await tx
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.teamId, teamId)))
    .limit(1);

  if (!item) {
    throw new Error("Item not found for team");
  }

  return item;
}

async function createIntraTeamStockTransaction(
  data: CreateStockTransactionInput,
): Promise<StockTransaction> {
  return sqlite.transaction(async (tx) => {
    const item = await loadItemForTeam(tx, data.itemId, data.teamId);
    await materializeItemStocksIfEmpty(tx, item);
    await applyLedgerChangeForType(tx, item, data);

    const bins = await listItemStocks(tx, item.id);
    assertMaximumStockNotExceeded(item, sumBinQuantities(bins));

    const [transaction] = await tx
      .insert(stockTransactions)
      .values(toStockTransactionInsertValues(data))
      .returning();

    await syncItemCatalogFromStocks(tx, data.itemId);

    return transaction;
  });
}

function requireDestinationTeamId(
  destinationTeamId: number | null | undefined,
): number {
  if (!destinationTeamId) {
    throw new Error("Destination team not found");
  }
  return destinationTeamId;
}

async function createTeamDestinationStockTransaction(
  data: CreateStockTransactionInput,
): Promise<StockTransaction> {
  return createInterTeamTransferTransaction({
    sourceItemId: data.itemId,
    sourceTeamId: data.teamId,
    destinationTeamId: requireDestinationTeamId(data.destinationTeamId),
    quantity: data.quantity,
    notes: coalesceNull(data.notes),
    userId: data.userId,
    sourceLocationId: coalesceNull(data.sourceLocationId),
    transferGroupId: coalesceNull(data.transferGroupId),
  });
}

/**
 * Create a stock transaction and update item stock
 */
export async function createStockTransaction(
  data: CreateStockTransactionInput,
): Promise<StockTransaction> {
  if (data.destinationKind === "team") {
    return createTeamDestinationStockTransaction(data);
  }

  return createIntraTeamStockTransaction(data);
}

function assertTeamsShareCompany(
  sourceTeam: TeamRow | undefined,
  destinationTeam: TeamRow | undefined,
): asserts destinationTeam is TeamRow {
  if (!destinationTeam) {
    throw new Error("Destination team not found");
  }

  if (
    !sourceTeam ||
    !sourceTeam.companyId ||
    !destinationTeam.companyId ||
    sourceTeam.companyId !== destinationTeam.companyId
  ) {
    throw new Error("Destination team must belong to the same company");
  }
}

async function loadTransferTeams(
  tx: TransactionExecutor,
  sourceTeamId: number,
  destinationTeamId: number,
): Promise<{ sourceTeam: TeamRow; destinationTeam: TeamRow }> {
  const [sourceTeam, destinationTeam] = await Promise.all([
    tx.select().from(teams).where(eq(teams.id, sourceTeamId)).limit(1),
    tx.select().from(teams).where(eq(teams.id, destinationTeamId)).limit(1),
  ]).then(([sourceRows, destinationRows]) => [
    sourceRows[0],
    destinationRows[0],
  ]);

  assertTeamsShareCompany(sourceTeam, destinationTeam);
  if (!sourceTeam) {
    throw new Error("Destination team must belong to the same company");
  }
  return { sourceTeam, destinationTeam };
}

async function resolveDestinationTeamLocation(
  tx: TransactionExecutor,
  destinationTeamId: number,
): Promise<Location> {
  const [destinationLocationByDefaultName] = await tx
    .select()
    .from(locations)
    .where(
      and(
        eq(locations.teamId, destinationTeamId),
        eq(locations.name, "Default Location"),
      ),
    )
    .limit(1);

  if (destinationLocationByDefaultName) {
    return destinationLocationByDefaultName;
  }

  const [destinationLocation] = await tx
    .select()
    .from(locations)
    .where(eq(locations.teamId, destinationTeamId))
    .limit(1);

  if (!destinationLocation) {
    throw new Error("Destination team has no location");
  }

  return destinationLocation;
}

async function findTeamItemByBarcode(
  tx: TransactionExecutor,
  teamId: number,
  barcode: string,
): Promise<Item | undefined> {
  const [item] = await tx
    .select()
    .from(items)
    .where(and(eq(items.teamId, teamId), eq(items.barcode, barcode)))
    .limit(1);
  return item;
}

async function insertDestinationTransferItem(
  tx: TransactionExecutor,
  sourceItem: Item,
  destinationTeamId: number,
  destinationLocationId: number,
): Promise<Item> {
  const [destinationItem] = await tx
    .insert(items)
    .values({
      name: sourceItem.name,
      sku: sourceItem.sku,
      barcode: sourceItem.barcode,
      cost: sourceItem.cost,
      price: sourceItem.price,
      itemType: sourceItem.itemType,
      brand: sourceItem.brand,
      photoData: sourceItem.photoData,
      initialQuantity: 0,
      currentStock: 0,
      minimumStock: sourceItem.minimumStock,
      maximumStock: sourceItem.maximumStock,
      customFields: sourceItem.customFields,
      teamId: destinationTeamId,
      locationId: destinationLocationId,
    })
    .returning();
  return destinationItem;
}

async function findOrCreateDestinationTransferItem(
  tx: TransactionExecutor,
  sourceItem: Item,
  destinationTeamId: number,
  destinationLocationId: number,
): Promise<Item> {
  const existing = sourceItem.barcode
    ? await findTeamItemByBarcode(tx, destinationTeamId, sourceItem.barcode)
    : undefined;
  if (existing) {
    return existing;
  }
  return insertDestinationTransferItem(
    tx,
    sourceItem,
    destinationTeamId,
    destinationLocationId,
  );
}

function transferGroupIdOrNew(transferGroupId?: string | null): string {
  return transferGroupId || randomUUID();
}

function coalesceLocationId(
  preferred: number | null,
  fallback: number | null,
): number | null {
  return preferred ?? fallback;
}

async function applyInterTeamStockMove(
  tx: TransactionExecutor,
  sourceItem: Item,
  destinationItem: Item,
  destinationLocationId: number,
  data: InterTeamTransferInput,
): Promise<void> {
  await addItemStockDelta(
    tx,
    sourceItem.id,
    coalesceLocationId(data.sourceLocationId, sourceItem.locationId),
    -data.quantity,
  );
  await materializeItemStocksIfEmpty(tx, destinationItem);
  await addItemStockDelta(
    tx,
    destinationItem.id,
    destinationLocationId,
    data.quantity,
  );
  const destinationBins = await listItemStocks(tx, destinationItem.id);
  assertMaximumStockNotExceeded(
    destinationItem,
    sumBinQuantities(destinationBins),
  );
}

async function insertLinkedTransferPair(
  tx: TransactionExecutor,
  params: {
    sourceItem: Item;
    destinationItem: Item;
    sourceTeam: TeamRow;
    destinationTeam: TeamRow;
    destinationLocation: Location;
    data: InterTeamTransferInput;
  },
): Promise<StockTransaction> {
  const transferGroupId = transferGroupIdOrNew(params.data.transferGroupId);
  const [sourceTransaction] = await tx
    .insert(stockTransactions)
    .values({
      itemId: params.sourceItem.id,
      teamId: params.data.sourceTeamId,
      transactionType: "stock_out",
      quantity: params.data.quantity,
      notes: params.data.notes,
      userId: params.data.userId,
      sourceLocationId: params.data.sourceLocationId,
      destinationKind: "team",
      destinationLabel: params.destinationTeam.name,
      counterpartyTeamId: params.data.destinationTeamId,
      transferGroupId,
    })
    .returning();

  const [destinationTransaction] = await tx
    .insert(stockTransactions)
    .values({
      itemId: params.destinationItem.id,
      teamId: params.data.destinationTeamId,
      transactionType: "stock_in",
      quantity: params.data.quantity,
      notes: params.data.notes,
      userId: params.data.userId,
      destinationLocationId: params.destinationLocation.id,
      destinationKind: "team",
      destinationLabel: params.sourceTeam.name,
      counterpartyTeamId: params.data.sourceTeamId,
      transferGroupId,
    })
    .returning();

  await tx
    .update(stockTransactions)
    .set({
      linkedTransactionId: destinationTransaction.id,
      updatedAt: new Date(),
    })
    .where(eq(stockTransactions.id, sourceTransaction.id));

  await tx
    .update(stockTransactions)
    .set({ linkedTransactionId: sourceTransaction.id, updatedAt: new Date() })
    .where(eq(stockTransactions.id, destinationTransaction.id));

  return sourceTransaction;
}

async function loadStockTransactionById(
  tx: TransactionExecutor,
  transactionId: number,
): Promise<StockTransaction> {
  const [updatedSourceTransaction] = await tx
    .select()
    .from(stockTransactions)
    .where(eq(stockTransactions.id, transactionId))
    .limit(1);
  return updatedSourceTransaction;
}

async function createInterTeamTransferTransaction(
  data: InterTeamTransferInput,
): Promise<StockTransaction> {
  return sqlite.transaction(async (tx) => {
    const { sourceTeam, destinationTeam } = await loadTransferTeams(
      tx,
      data.sourceTeamId,
      data.destinationTeamId,
    );
    const sourceItem = await loadItemForTeam(
      tx,
      data.sourceItemId,
      data.sourceTeamId,
    );

    await materializeItemStocksIfEmpty(tx, sourceItem);
    await assertItemIsAtSourceLocation(
      tx,
      sourceItem,
      coalesceLocationId(data.sourceLocationId, sourceItem.locationId),
      data.quantity,
    );

    const destinationLocation = await resolveDestinationTeamLocation(
      tx,
      data.destinationTeamId,
    );
    const destinationItem = await findOrCreateDestinationTransferItem(
      tx,
      sourceItem,
      data.destinationTeamId,
      destinationLocation.id,
    );

    await applyInterTeamStockMove(
      tx,
      sourceItem,
      destinationItem,
      destinationLocation.id,
      data,
    );
    const sourceTransaction = await insertLinkedTransferPair(tx, {
      sourceItem,
      destinationItem,
      sourceTeam,
      destinationTeam,
      destinationLocation,
      data,
    });

    await syncItemCatalogFromStocks(tx, sourceItem.id);
    await syncItemCatalogFromStocks(tx, destinationItem.id);

    return loadStockTransactionById(tx, sourceTransaction.id);
  });
}

/**
 * Get stock transactions for a team with related data
 */
export interface TransactionWithDetails {
  id: number;
  itemId: number;
  teamId: number;
  transactionType: StockTransactionType;
  quantity: number;
  notes: string | null;
  userId: number;
  sourceLocationId: number | null;
  destinationLocationId: number | null;
  destinationKind: StockTransactionDestinationKind | null;
  destinationLabel: string | null;
  counterpartyTeamId: number | null;
  linkedTransactionId: number | null;
  transferGroupId: string | null;
  createdAt: Date;
  updatedAt: Date;
  item: {
    id: number;
    name: string | null;
    sku: string | null;
    barcode: string | null;
  } | null;
  user: {
    id: number;
    email: string;
  } | null;
  sourceLocation: {
    id: number;
    name: string;
  } | null;
  destinationLocation: {
    id: number;
    name: string;
  } | null;
  counterpartyTeam: {
    id: number;
    name: string;
  } | null;
}

function uniqueIds(values: Array<number | null | undefined>): number[] {
  return [...new Set(values.filter((id): id is number => id != null))];
}

type TransactionRelatedMaps = {
  items: Map<number, typeof items.$inferSelect>;
  users: Map<number, typeof users.$inferSelect>;
  locations: Map<number, typeof locations.$inferSelect>;
  teams: Map<number, typeof teams.$inferSelect>;
};

async function loadTransactionRelatedMaps(
  rows: StockTransaction[],
): Promise<TransactionRelatedMaps> {
  const itemIds = uniqueIds(rows.map((row) => row.itemId));
  const userIds = uniqueIds(rows.map((row) => row.userId));
  const locationIds = uniqueIds(
    rows.flatMap((row) => [row.sourceLocationId, row.destinationLocationId]),
  );
  const counterpartyTeamIds = uniqueIds(
    rows.map((row) => row.counterpartyTeamId),
  );

  const [itemsData, usersData, locationsData, teamsData] = await Promise.all([
    itemIds.length > 0
      ? sqlite.select().from(items).where(inArray(items.id, itemIds))
      : Promise.resolve([]),
    userIds.length > 0
      ? sqlite.select().from(users).where(inArray(users.id, userIds))
      : Promise.resolve([]),
    locationIds.length > 0
      ? sqlite
          .select()
          .from(locations)
          .where(inArray(locations.id, locationIds))
      : Promise.resolve([]),
    counterpartyTeamIds.length > 0
      ? sqlite
          .select()
          .from(teams)
          .where(inArray(teams.id, counterpartyTeamIds))
      : Promise.resolve([]),
  ]);

  return {
    items: new Map(itemsData.map((item) => [item.id, item])),
    users: new Map(usersData.map((user) => [user.id, user])),
    locations: new Map(locationsData.map((loc) => [loc.id, loc])),
    teams: new Map(teamsData.map((team) => [team.id, team])),
  };
}

function namedRef(
  record: { id: number; name: string } | undefined,
): { id: number; name: string } | null {
  if (!record) {
    return null;
  }
  return { id: record.id, name: record.name };
}

function mapGet<T>(records: Map<number, T>, id: number | null): T | undefined {
  if (id == null) {
    return undefined;
  }
  return records.get(id);
}

function toTransactionWithDetails(
  row: StockTransaction,
  maps: TransactionRelatedMaps,
): TransactionWithDetails {
  const item = maps.items.get(row.itemId);
  const user = maps.users.get(row.userId);
  const sourceLoc = mapGet(maps.locations, row.sourceLocationId);
  const destLoc = mapGet(maps.locations, row.destinationLocationId);
  const counterpartyTeam = mapGet(maps.teams, row.counterpartyTeamId);

  return {
    id: row.id,
    itemId: row.itemId,
    teamId: row.teamId,
    transactionType: row.transactionType,
    quantity: row.quantity,
    notes: row.notes,
    userId: row.userId,
    sourceLocationId: row.sourceLocationId,
    destinationLocationId: row.destinationLocationId,
    destinationKind: row.destinationKind,
    destinationLabel: row.destinationLabel,
    counterpartyTeamId: row.counterpartyTeamId,
    linkedTransactionId: row.linkedTransactionId,
    transferGroupId: row.transferGroupId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    item: item
      ? {
          id: item.id,
          name: item.name,
          sku: item.sku,
          barcode: item.barcode,
        }
      : null,
    user: user ? { id: user.id, email: user.email } : null,
    sourceLocation: namedRef(sourceLoc),
    destinationLocation: namedRef(destLoc),
    counterpartyTeam: namedRef(counterpartyTeam),
  };
}

function includesNormalized(
  value: string | null | undefined,
  needle: string,
): boolean {
  if (!value) {
    return false;
  }
  return value.toLowerCase().includes(needle);
}

function itemSearchFields(
  item: typeof items.$inferSelect | undefined,
): Array<string | null | undefined> {
  if (!item) {
    return [undefined, undefined, undefined];
  }
  return [item.name, item.sku, item.barcode];
}

function recordName(record: { name: string } | undefined): string | undefined {
  if (!record) {
    return undefined;
  }
  return record.name;
}

function userEmail(
  user: typeof users.$inferSelect | undefined,
): string | undefined {
  if (!user) {
    return undefined;
  }
  return user.email;
}

function transactionSearchValues(
  row: StockTransaction,
  maps: TransactionRelatedMaps,
): Array<string | null | undefined> {
  const item = maps.items.get(row.itemId);
  const user = maps.users.get(row.userId);
  return [
    ...itemSearchFields(item),
    userEmail(user),
    recordName(mapGet(maps.locations, row.sourceLocationId)),
    recordName(mapGet(maps.locations, row.destinationLocationId)),
    row.destinationLabel,
    row.transferGroupId,
    recordName(mapGet(maps.teams, row.counterpartyTeamId)),
  ];
}

function anyValueMatches(
  values: Array<string | null | undefined>,
  search: string,
): boolean {
  for (const value of values) {
    if (includesNormalized(value, search)) {
      return true;
    }
  }
  return false;
}

function transactionMatchesFilters(
  row: StockTransaction,
  maps: TransactionRelatedMaps,
  search: string | undefined,
  sku: string | undefined,
): boolean {
  const item = maps.items.get(row.itemId);
  if (sku && !includesNormalized(item?.sku, sku)) {
    return false;
  }
  if (!search) {
    return true;
  }
  return anyValueMatches(transactionSearchValues(row, maps), search);
}

async function hydrateStockTransactionsWithDetails(
  rows: StockTransaction[],
  searchQuery?: string,
  skuQuery?: string,
): Promise<TransactionWithDetails[]> {
  const maps = await loadTransactionRelatedMaps(rows);
  const search = searchQuery?.trim().toLowerCase() || undefined;
  const sku = skuQuery?.trim().toLowerCase() || undefined;
  const filtered =
    search || sku
      ? rows.filter((row) => transactionMatchesFilters(row, maps, search, sku))
      : rows;
  return filtered.map((row) => toTransactionWithDetails(row, maps));
}

export async function getTeamStockTransactionsWithDetails(
  teamId: number,
  searchQuery?: string,
  skuQuery?: string,
): Promise<TransactionWithDetails[]> {
  const allTransactions = await sqlite
    .select()
    .from(stockTransactions)
    .where(eq(stockTransactions.teamId, teamId))
    .orderBy(desc(stockTransactions.createdAt));

  return hydrateStockTransactionsWithDetails(
    allTransactions,
    searchQuery,
    skuQuery,
  );
}

/**
 * Get stock transactions for a team (simple version)
 */
export async function getTeamStockTransactions(
  teamId: number,
): Promise<StockTransaction[]> {
  return await sqlite
    .select()
    .from(stockTransactions)
    .where(eq(stockTransactions.teamId, teamId))
    .orderBy(desc(stockTransactions.createdAt));
}

/**
 * Get stock transactions for a specific item with related data
 */
export async function getItemStockTransactionsWithDetails(
  teamId: number,
  itemId: number,
): Promise<TransactionWithDetails[]> {
  const allTransactions = await sqlite
    .select()
    .from(stockTransactions)
    .where(
      and(
        eq(stockTransactions.teamId, teamId),
        eq(stockTransactions.itemId, itemId),
      ),
    )
    .orderBy(desc(stockTransactions.createdAt));

  return hydrateStockTransactionsWithDetails(allTransactions);
}

/**
 * Delete a stock transaction
 */
export async function deleteStockTransaction(
  transactionId: number,
  teamId: number,
): Promise<boolean> {
  return sqlite.transaction(async (tx) => {
    const [transaction] = await tx
      .select()
      .from(stockTransactions)
      .where(
        and(
          eq(stockTransactions.id, transactionId),
          eq(stockTransactions.teamId, teamId),
        ),
      )
      .limit(1);

    if (!transaction) {
      return false;
    }

    const transactionIdsToDelete = [transaction.id];
    const affectedItemIds = [transaction.itemId];

    if (transaction.linkedTransactionId) {
      const [linkedTransaction] = await tx
        .select()
        .from(stockTransactions)
        .where(eq(stockTransactions.id, transaction.linkedTransactionId))
        .limit(1);

      if (linkedTransaction) {
        transactionIdsToDelete.push(linkedTransaction.id);
        affectedItemIds.push(linkedTransaction.itemId);
      }
    }

    const result = await tx
      .delete(stockTransactions)
      .where(inArray(stockTransactions.id, transactionIdsToDelete));

    if (!hasAffectedRows(result)) {
      return false;
    }

    for (const itemId of [...new Set(affectedItemIds)]) {
      await rebuildItemStocksFromLedger(tx, itemId);
    }

    return true;
  });
}

export async function deleteItemStockTransactions(
  teamId: number,
  itemId: number,
): Promise<void> {
  await sqlite
    .delete(stockTransactions)
    .where(
      and(
        eq(stockTransactions.teamId, teamId),
        eq(stockTransactions.itemId, itemId),
      ),
    );
}
