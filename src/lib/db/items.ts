import { sqlite } from "@/db/client";
import { items, locations, stockTransactions } from "@/db/schema";
import { and, eq, type SQL } from "drizzle-orm";
import type { Item, ItemCustomFields } from "@/db/schema";
import { insertOpeningItemStock } from "./item-stocks";
import { findFirstEq } from "@/lib/db/sqlite-first";

type ItemInsertInput = {
  name: string;
  sku?: string | null;
  barcode: string;
  cost?: number | null;
  price?: number | null;
  itemType?: string | null;
  brand?: string | null;
  photoData?: string | null;
  teamId: number;
  locationId?: number | null;
  initialQuantity?: number;
  currentStock?: number;
  minimumStock?: number;
  maximumStock?: number | null;
  customFields?: ItemCustomFields | null;
};

type ItemPatchInput = {
  name?: string | null;
  sku?: string | null;
  barcode?: string | null;
  cost?: number | null;
  price?: number | null;
  itemType?: string | null;
  brand?: string | null;
  photoData?: string | null;
  locationId?: number | null;
  minimumStock?: number;
  maximumStock?: number | null;
  customFields?: ItemCustomFields | null;
};

type ItemUpdateSet = {
  name?: string | null;
  sku?: string | null;
  barcode?: string | null;
  cost?: number | null;
  price?: number | null;
  itemType?: string | null;
  brand?: string | null;
  photoData?: string | null;
  locationId?: number | null;
  minimumStock?: number;
  maximumStock?: number | null;
  customFields?: ItemCustomFields | null;
  updatedAt: Date;
};

const ITEM_NULLABLE_PATCH_KEYS = [
  "name",
  "sku",
  "barcode",
  "cost",
  "price",
  "itemType",
  "brand",
  "photoData",
  "locationId",
  "maximumStock",
  "customFields",
] as const;

function orNull<T>(value: T | null | undefined): T | null {
  return value || null;
}

function orZero(value: number | undefined): number {
  return value || 0;
}

function currentStockValue(
  current: number | undefined,
  initial: number | undefined,
): number {
  return current ?? initial ?? 0;
}

function toItemInsertValues(entry: ItemInsertInput) {
  return {
    name: entry.name,
    sku: orNull(entry.sku),
    barcode: entry.barcode,
    cost: orNull(entry.cost),
    price: orNull(entry.price),
    itemType: orNull(entry.itemType),
    brand: orNull(entry.brand),
    photoData: orNull(entry.photoData),
    teamId: entry.teamId,
    locationId: orNull(entry.locationId),
    initialQuantity: orZero(entry.initialQuantity),
    currentStock: currentStockValue(entry.currentStock, entry.initialQuantity),
    minimumStock: orZero(entry.minimumStock),
    maximumStock: entry.maximumStock ?? null,
    customFields: entry.customFields ?? null,
  };
}

function buildItemUpdatePatch(data: ItemPatchInput): ItemUpdateSet {
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  for (const key of ITEM_NULLABLE_PATCH_KEYS) {
    if (data[key] !== undefined) {
      patch[key] = data[key] ?? null;
    }
  }
  if (data.minimumStock !== undefined) {
    patch.minimumStock = data.minimumStock ?? 0;
  }
  return patch as ItemUpdateSet;
}

function isCustomFieldRenamePair(fromKey: string, toKey: string): boolean {
  return Boolean(fromKey.trim() && toKey.trim() && fromKey !== toKey);
}

function renameCustomFieldKeys(
  customFields: ItemCustomFields,
  entries: Array<[string, string]>,
): ItemCustomFields | null {
  let changed = false;
  const nextCustomFields = { ...customFields };
  for (const [fromKey, toKey] of entries) {
    if (!(fromKey in nextCustomFields)) {
      continue;
    }

    const originalValue = nextCustomFields[fromKey];
    delete nextCustomFields[fromKey];
    if (!(toKey in nextCustomFields)) {
      nextCustomFields[toKey] = originalValue;
    }
    changed = true;
  }
  if (!changed) {
    return null;
  }
  return nextCustomFields;
}

async function persistRenamedCustomFields(
  teamItem: { id: number; customFields: ItemCustomFields | null },
  entries: Array<[string, string]>,
): Promise<void> {
  if (!teamItem.customFields) {
    return;
  }

  const nextCustomFields = renameCustomFieldKeys(
    teamItem.customFields,
    entries,
  );
  if (!nextCustomFields) {
    return;
  }

  await sqlite
    .update(items)
    .set({
      customFields: nextCustomFields,
      updatedAt: new Date(),
    })
    .where(eq(items.id, teamItem.id));
}

async function itemsWithLocationName(
  where: SQL | undefined,
): Promise<(Item & { locationName?: string | null })[]> {
  const teamItems = await sqlite
    .select({
      item: items,
      locationName: locations.name,
    })
    .from(items)
    .leftJoin(locations, eq(items.locationId, locations.id))
    .where(where);

  return teamItems.map((row) => ({
    ...row.item,
    locationName: row.locationName || null,
  }));
}

export async function getTeamItems(
  teamId: number,
): Promise<(Item & { locationName?: string | null })[]> {
  return itemsWithLocationName(eq(items.teamId, teamId));
}

export async function getTeamItemsByBarcode(
  teamId: number,
  barcode: string,
): Promise<(Item & { locationName?: string | null })[]> {
  return itemsWithLocationName(and(eq(items.teamId, teamId), eq(items.barcode, barcode)));
}

export async function getItemById(itemId: number): Promise<Item | null> {
  return findFirstEq(items, items.id, itemId);
}

/**
 * Get item by ID with location name
 */
export async function getItemByIdWithLocation(
  itemId: number,
): Promise<(Item & { locationName?: string | null }) | null> {
  const [row] = await sqlite
    .select({
      item: items,
      locationName: locations.name,
    })
    .from(items)
    .leftJoin(locations, eq(items.locationId, locations.id))
    .where(eq(items.id, itemId))
    .limit(1);

  if (!row?.item) return null;
  return {
    ...row.item,
    locationName: row.locationName || null,
  };
}

/**
 * Create a new item
 */
export async function createItem(data: ItemInsertInput): Promise<Item> {
  return sqlite.transaction(async (tx) => {
    const [item] = await tx
      .insert(items)
      .values(toItemInsertValues(data))
      .returning();
    await insertOpeningItemStock(tx, item);
    return item;
  });
}

/**
 * Create many items in a single transaction.
 */
export async function createItemsBulk(
  data: ItemInsertInput[],
): Promise<Item[]> {
  if (data.length === 0) {
    return [];
  }

  return sqlite.transaction(async (tx) => {
    const createdItems: Item[] = [];

    for (const entry of data) {
      const [item] = await tx
        .insert(items)
        .values(toItemInsertValues(entry))
        .returning();
      await insertOpeningItemStock(tx, item);

      createdItems.push(item);
    }

    return createdItems;
  });
}

/**
 * Update an item
 */
export async function updateItem(
  itemId: number,
  data: ItemPatchInput,
): Promise<Item> {
  const [item] = await sqlite
    .update(items)
    .set(buildItemUpdatePatch(data))
    .where(eq(items.id, itemId))
    .returning();

  if (!item) {
    throw new Error("Item not found");
  }

  return item;
}

/**
 * Check if an item has any stock transactions
 */
export async function itemHasTransactions(itemId: number): Promise<boolean> {
  const rows = await sqlite
    .select()
    .from(stockTransactions)
    .where(eq(stockTransactions.itemId, itemId))
    .limit(1);
  return rows.length > 0;
}

/**
 * Delete an item. Fails if the item has stock transactions.
 */
export async function deleteItem(itemId: number): Promise<void> {
  await sqlite.delete(items).where(eq(items.id, itemId));
}

export async function renameTeamItemCustomFieldKeys(
  teamId: number,
  renameMap: Record<string, string>,
): Promise<void> {
  const entries = Object.entries(renameMap).filter(([fromKey, toKey]) =>
    isCustomFieldRenamePair(fromKey, toKey),
  );
  if (entries.length === 0) {
    return;
  }

  const teamItems = await sqlite
    .select({ id: items.id, customFields: items.customFields })
    .from(items)
    .where(eq(items.teamId, teamId));

  for (const teamItem of teamItems) {
    await persistRenamedCustomFields(teamItem, entries);
  }
}
