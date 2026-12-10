import {
  createItem,
  createItemsBulk,
  deleteItem,
  getItemById,
  getItemByIdWithLocation,
  getTeamItemsByBarcode,
  getTeamItems,
  itemHasTransactions,
  updateItem,
} from "@/lib/db/items";
import { getTeamLocations } from "@/lib/db/locations";
import { deleteItemStockTransactions } from "@/lib/db/stock-transactions";
import { ERROR_CODES } from "@/lib/errors";
import { isUniqueConstraintError } from "@/lib/error-utils";
import {
  authorizeTeamAccess,
  authorizeTeamPermission,
} from "@/lib/permissions";
import { parseItemPayload } from "@/lib/contracts/schemas";
import { parseCsv } from "@/lib/csv-parse";
import { mapImageUploadError } from "@/lib/image-upload-error";
import { uploadItemImageToS3 } from "@/lib/services/item-images";
import type { ItemDto, ServiceResult } from "@/lib/services/types";
import {
  authServiceError,
  conflictValidationServiceError,
  itemMaximumStockExceededServiceError,
  internalServiceError,
  makeServiceError,
  notFoundServiceError,
  validationServiceError,
} from "@/lib/services/errors";
import { buildItemMaximumStockExceededMessage } from "@/lib/db/item-stock-conflict-errors";
import { toItemDto } from "@/lib/services/mappers";
import type {
  ItemCustomFields,
  TeamItemCustomFieldSchemaEntry,
} from "@/db/schema";

export type ItemLookupCandidateDto = Pick<
  ItemDto,
  | "id"
  | "name"
  | "sku"
  | "barcode"
  | "currentStock"
  | "locationName"
  | "photoData"
  | "customFields"
>;

type CsvImportRowStatus = "valid" | "invalid";

type ItemCsvImportRow = {
  line: number;
  status: CsvImportRowStatus;
  item: ItemWritePayload | null;
  errors: string[];
};

type ItemCsvImportPreview = {
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
  };
  rows: ItemCsvImportRow[];
};

type ItemCsvImportResult = {
  summary: {
    totalRows: number;
    importedRows: number;
    rejectedRows: number;
  };
};

type ItemWritePayload = {
  name?: string;
  sku?: string | null;
  barcode?: string;
  cost?: number | null;
  price?: number | null;
  itemType?: string | null;
  brand?: string | null;
  photoData?: string | null;
  locationId?: number | null;
  initialQuantity?: number;
  currentStock?: number;
  minimumStock?: number;
  customFields?: ItemCustomFields | null;
};

const CSV_HEADER_ALIASES: Record<string, string[]> = {
  name: ["name", "nome", "nom"],
  sku: ["sku"],
  barcode: [
    "barcode",
    "codigo de barras",
    "código de barras",
    "code-barres",
    "code barres",
  ],
  type: ["type", "tipo"],
  stock: ["stock", "estoque"],
  price: ["price", "preco", "preço", "prix"],
  location: ["location", "localizacao", "localização", "emplacement"],
};

function normalizeCsvHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function parseCsvImportPayload(
  payload: unknown
): { ok: true; csvContent: string } | { ok: false; error: string } {
  if (!payload || typeof payload !== "object" || !("csvContent" in payload)) {
    return { ok: false, error: "CSV content is required" };
  }

  const csvContent = payload.csvContent;
  if (typeof csvContent !== "string" || !csvContent.trim()) {
    return { ok: false, error: "CSV content is required" };
  }

  return { ok: true, csvContent };
}

function mapHeaderIndexes(headers: string[]): Map<string, number> {
  const normalizedHeaders = headers.map(normalizeCsvHeader);
  const headerIndexes = new Map<string, number>();

  for (const [canonicalKey, aliases] of Object.entries(CSV_HEADER_ALIASES)) {
    const headerIndex = normalizedHeaders.findIndex((header) =>
      aliases.includes(header)
    );
    if (headerIndex >= 0) {
      headerIndexes.set(canonicalKey, headerIndex);
    }
  }

  return headerIndexes;
}

function getCsvCell(
  row: string[],
  headerIndexes: Map<string, number>,
  key: string
): string {
  const index = headerIndexes.get(key);
  if (index === undefined) {
    return "";
  }

  return row[index]?.trim() ?? "";
}

function isBlank(value: string | undefined): boolean {
  return !value || !value.trim();
}

function isValidNumericField(value: string): boolean {
  return value.trim() !== "" && Number.isFinite(Number(value));
}

function missingCsvHeaderError(
  headerIndexes: Map<string, number>
): ServiceResult<ItemCsvImportPreview> | null {
  const missingHeaders = ["name", "barcode"].filter(
    (key) => !headerIndexes.has(key)
  );
  if (missingHeaders.length === 0) {
    return null;
  }
  const displayLabels: Record<string, string> = {
    name: "Name",
    barcode: "Barcode",
  };
  return {
    ok: false,
    error: validationServiceError(
      `Missing required CSV headers: ${missingHeaders.map((key) => displayLabels[key] ?? key).join(", ")}`
    ),
  };
}

function collectCsvRowErrors(params: {
  rawName: string;
  rawBarcode: string;
  rawStock: string;
  rawPrice: string;
  rawLocation: string;
  locationId: number | null;
}): string[] {
  const errors: string[] = [];
  if (isBlank(params.rawName)) {
    errors.push("Item name is required");
  }
  if (isBlank(params.rawBarcode)) {
    errors.push("Barcode is required");
  }
  if (params.rawStock && !isValidNumericField(params.rawStock)) {
    errors.push("Current stock must be a valid number");
  }
  if (params.rawPrice && !isValidNumericField(params.rawPrice)) {
    errors.push("Price must be a valid number");
  }
  if (params.rawLocation && params.locationId === null) {
    errors.push(
      `Location "${params.rawLocation}" was not found for this team`
    );
  }
  return errors;
}

function csvOptionalCell(
  row: string[],
  headerIndexes: Map<string, number>,
  key: string
): string | undefined {
  return getCsvCell(row, headerIndexes, key) || undefined;
}

function resolveCsvLocationId(
  rawLocation: string,
  locationsByName: Map<string, number>
): number | null {
  if (!rawLocation) {
    return null;
  }
  return locationsByName.get(normalizeCsvHeader(rawLocation)) ?? null;
}

function invalidCsvImportRow(
  line: number,
  errors: string[],
  fallbackError: string
): ItemCsvImportRow {
  return {
    line,
    status: "invalid",
    item: null,
    errors: errors.length > 0 ? errors : [fallbackError],
  };
}

function mapCsvRowToImportRow(params: {
  row: string[];
  line: number;
  headerIndexes: Map<string, number>;
  locationsByName: Map<string, number>;
}): ItemCsvImportRow {
  const rawName = getCsvCell(params.row, params.headerIndexes, "name");
  const rawBarcode = getCsvCell(params.row, params.headerIndexes, "barcode");
  const rawStock = getCsvCell(params.row, params.headerIndexes, "stock");
  const rawPrice = getCsvCell(params.row, params.headerIndexes, "price");
  const rawLocation = getCsvCell(params.row, params.headerIndexes, "location");
  const locationId = resolveCsvLocationId(rawLocation, params.locationsByName);

  const errors = collectCsvRowErrors({
    rawName,
    rawBarcode,
    rawStock,
    rawPrice,
    rawLocation,
    locationId,
  });

  const candidatePayload = {
    name: csvOptionalCell(params.row, params.headerIndexes, "name"),
    sku: csvOptionalCell(params.row, params.headerIndexes, "sku"),
    barcode: csvOptionalCell(params.row, params.headerIndexes, "barcode"),
    itemType: csvOptionalCell(params.row, params.headerIndexes, "type"),
    currentStock: csvOptionalCell(params.row, params.headerIndexes, "stock"),
    initialQuantity: csvOptionalCell(params.row, params.headerIndexes, "stock"),
    price: csvOptionalCell(params.row, params.headerIndexes, "price"),
    locationId,
  };

  const validation = parseItemPayload(candidatePayload, "create");
  if (!validation.ok) {
    if (!errors.includes(validation.error)) {
      errors.push(validation.error);
    }
    return invalidCsvImportRow(params.line, errors, validation.error);
  }
  if (errors.length > 0) {
    return invalidCsvImportRow(params.line, errors, errors[0]);
  }

  const opening =
    validation.data.currentStock ?? validation.data.initialQuantity ?? 0;
  return {
    line: params.line,
    status: "valid",
    item: {
      ...validation.data,
      initialQuantity: opening,
      currentStock: opening,
    },
    errors: [],
  };
}

async function buildItemCsvImportPreview(params: {
  teamId: number;
  csvContent: string;
}): Promise<ServiceResult<ItemCsvImportPreview>> {
  const parsedRows = parseCsv(params.csvContent);
  if (parsedRows.length === 0) {
    return {
      ok: false,
      error: validationServiceError("CSV file is empty"),
    };
  }

  const [headers, ...dataRows] = parsedRows;
  const headerIndexes = mapHeaderIndexes(headers);
  const missing = missingCsvHeaderError(headerIndexes);
  if (missing) {
    return missing;
  }

  const teamLocations = await getTeamLocations(params.teamId);
  const locationsByName = new Map(
    teamLocations.map(
      (location) => [normalizeCsvHeader(location.name), location.id] as const
    )
  );

  const rows = dataRows.map((row, index) =>
    mapCsvRowToImportRow({
      row,
      line: index + 2,
      headerIndexes,
      locationsByName,
    })
  );
  const validRows = rows.filter((row) => row.status === "valid").length;

  return {
    ok: true,
    data: {
      summary: {
        totalRows: rows.length,
        validRows,
        invalidRows: rows.length - validRows,
      },
      rows,
    },
  };
}

function validateCustomFieldsAgainstActiveSchema(params: {
  customFields: ItemCustomFields | null | undefined;
  schema: TeamItemCustomFieldSchemaEntry[] | null | undefined;
  allowedLegacyKeys?: string[];
}): string | null {
  if (params.customFields === undefined || params.customFields === null) {
    return null;
  }

  const schema = params.schema ?? null;
  if (!schema || schema.length === 0) {
    return null;
  }

  const activeKeys = new Set(
    schema.filter((entry) => entry.active).map((entry) => entry.key)
  );
  const legacyKeys = new Set((params.allowedLegacyKeys ?? []).filter(Boolean));
  const invalidKeys = Object.keys(params.customFields).filter(
    (key) => !activeKeys.has(key) && !legacyKeys.has(key)
  );
  if (invalidKeys.length === 0) {
    return null;
  }

  return `Item custom fields contain keys that are not active in team schema: ${invalidKeys.join(", ")}`;
}

export async function getTeamItemDetails(params: {
  teamId: number;
  itemId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<{ item: ItemDto }>> {
  const auth = await authorizeTeamAccess({
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  const item = await getItemByIdWithLocation(params.itemId);
  if (!item) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.ITEM_NOT_FOUND, "Item not found"),
    };
  }

  if (item.teamId !== params.teamId) {
    return {
      ok: false,
      error: makeServiceError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Item does not belong to this team"
      ),
    };
  }

  return { ok: true, data: { item: toItemDto(item) } };
}

export async function listTeamItemsForUser(params: {
  teamId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<{ items: ItemDto[] }>> {
  const auth = await authorizeTeamAccess({
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  try {
    const items = await getTeamItems(params.teamId);
    return { ok: true, data: { items: items.map((item) => toItemDto(item)) } };
  } catch {
    return {
      ok: false,
      error: internalServiceError("An error occurred while fetching items"),
    };
  }
}

export async function lookupTeamItemsByCodeForUser(params: {
  teamId: number;
  code: string;
  requestUserId: number | null;
}): Promise<ServiceResult<{ items: ItemLookupCandidateDto[] }>> {
  const normalizedCode = params.code.trim();
  if (!normalizedCode) {
    return {
      ok: false,
      error: validationServiceError("Code is required"),
    };
  }

  const auth = await authorizeTeamAccess({
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  try {
    const foundItems = await getTeamItemsByBarcode(
      params.teamId,
      normalizedCode
    );
    const items = foundItems.map((item) => {
      const dto = toItemDto(item);
      return {
        id: dto.id,
        name: dto.name,
        sku: dto.sku,
        barcode: dto.barcode,
        currentStock: dto.currentStock,
        locationName: dto.locationName ?? null,
        photoData: dto.photoData ?? null,
        customFields: dto.customFields ?? null,
      };
    });

    return { ok: true, data: { items } };
  } catch {
    return {
      ok: false,
      error: internalServiceError(
        "An error occurred while looking up items by code"
      ),
    };
  }
}

export async function previewTeamItemsCsvImport(params: {
  teamId: number;
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<ItemCsvImportPreview>> {
  const auth = await authorizeTeamPermission({
    permission: "item:write",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return {
      ok: false,
      error: authServiceError(auth),
    };
  }

  const parsedPayload = parseCsvImportPayload(params.payload);
  if (!parsedPayload.ok) {
    return {
      ok: false,
      error: validationServiceError(parsedPayload.error),
    };
  }

  try {
    return await buildItemCsvImportPreview({
      teamId: params.teamId,
      csvContent: parsedPayload.csvContent,
    });
  } catch {
    return {
      ok: false,
      error: internalServiceError(
        "An error occurred while previewing CSV import"
      ),
    };
  }
}

function orNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function orZero(value: number | null | undefined): number {
  return value ?? 0;
}

function toBulkItemInsert(item: ItemWritePayload, teamId: number) {
  return {
    name: item.name!,
    sku: orNull(item.sku),
    barcode: item.barcode!,
    cost: orNull(item.cost),
    price: orNull(item.price),
    itemType: orNull(item.itemType),
    brand: orNull(item.brand),
    photoData: orNull(item.photoData),
    teamId,
    locationId: orNull(item.locationId),
    initialQuantity: orZero(item.initialQuantity),
    currentStock: orZero(item.currentStock ?? item.initialQuantity),
    minimumStock: orZero(item.minimumStock),
    customFields: orNull(item.customFields),
  };
}

function csvInvalidRowsError(invalidRows: number): ServiceResult<ItemCsvImportResult> {
  const plural = invalidRows === 1 ? "row" : "rows";
  return {
    ok: false,
    error: validationServiceError(
      `CSV import contains ${invalidRows} invalid ${plural}. Fix the preview errors and try again.`
    ),
  };
}

function validCsvItems(rows: ItemCsvImportRow[]): ItemWritePayload[] {
  return rows
    .filter(
      (row): row is ItemCsvImportRow & { item: ItemWritePayload } =>
        row.status === "valid" && row.item !== null
    )
    .map((row) => row.item);
}

export async function importTeamItemsCsv(params: {
  teamId: number;
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<ItemCsvImportResult>> {
  const auth = await authorizeTeamPermission({
    permission: "item:write",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return {
      ok: false,
      error: authServiceError(auth),
    };
  }

  const parsedPayload = parseCsvImportPayload(params.payload);
  if (!parsedPayload.ok) {
    return {
      ok: false,
      error: validationServiceError(parsedPayload.error),
    };
  }

  const preview = await buildItemCsvImportPreview({
    teamId: params.teamId,
    csvContent: parsedPayload.csvContent,
  });
  if (!preview.ok) {
    return preview;
  }
  if (preview.data.summary.invalidRows > 0) {
    return csvInvalidRowsError(preview.data.summary.invalidRows);
  }

  const validRows = validCsvItems(preview.data.rows);
  try {
    await createItemsBulk(
      validRows.map((item) => toBulkItemInsert(item, params.teamId))
    );
    return {
      ok: true,
      data: {
        summary: {
          totalRows: preview.data.summary.totalRows,
          importedRows: validRows.length,
          rejectedRows: 0,
        },
      },
    };
  } catch {
    return {
      ok: false,
      error: internalServiceError("An error occurred while importing items"),
    };
  }
}

async function resolveUploadedItemPhoto(params: {
  teamId: number;
  photoData: string | null | undefined;
  requestHost?: string | null;
}): Promise<ServiceResult<string | null | undefined>> {
  if (!params.photoData || !params.photoData.startsWith("data:image/")) {
    return { ok: true, data: params.photoData };
  }
  try {
    const photoData = await uploadItemImageToS3({
      teamId: params.teamId,
      dataUrl: params.photoData,
      runtimeHost: params.requestHost,
    });
    return { ok: true, data: photoData };
  } catch (error) {
    return {
      ok: false,
      error: validationServiceError(mapImageUploadError(error)),
    };
  }
}

function maximumStockExceededResult(params: {
  itemName: string | null;
  maximumStock: number;
  currentStock: number;
}): ServiceResult<{ item: ItemDto }> {
  return {
    ok: false,
    error: itemMaximumStockExceededServiceError(
      buildItemMaximumStockExceededMessage(params)
    ),
  };
}

function mapItemWriteConstraintError(
  error: unknown,
  fallback: string
): ServiceResult<{ item: ItemDto }> {
  if (isUniqueConstraintError(error)) {
    return {
      ok: false,
      error: conflictValidationServiceError(
        "An item with this barcode already exists"
      ),
    };
  }
  return {
    ok: false,
    error: internalServiceError(fallback),
  };
}

function toCreateItemInput(
  payload: ItemWritePayload,
  photoData: string | null,
  teamId: number
) {
  return {
    name: payload.name!,
    sku: orNull(payload.sku),
    barcode: payload.barcode!,
    cost: orNull(payload.cost),
    price: orNull(payload.price),
    itemType: orNull(payload.itemType),
    brand: orNull(payload.brand),
    photoData,
    teamId,
    locationId: orNull(payload.locationId),
    initialQuantity: orZero(payload.initialQuantity),
    currentStock: payload.currentStock ?? undefined,
    minimumStock: orZero(payload.minimumStock),
    maximumStock: orNull(payload.maximumStock),
    customFields: orNull(payload.customFields),
  };
}

function openingStock(payload: ItemWritePayload): number {
  return payload.currentStock ?? payload.initialQuantity ?? 0;
}

function customFieldsSchemaError(
  payload: ItemWritePayload,
  schema: TeamItemCustomFieldSchemaEntry[] | null | undefined,
  allowedLegacyKeys?: string[]
): ServiceResult<{ item: ItemDto }> | null {
  const error = validateCustomFieldsAgainstActiveSchema({
    customFields: payload.customFields,
    schema,
    allowedLegacyKeys,
  });
  if (!error) {
    return null;
  }
  return { ok: false, error: validationServiceError(error) };
}

function exceedsMaximumStock(
  maximumStock: number | null | undefined,
  currentStock: number
): maximumStock is number {
  return maximumStock != null && currentStock > maximumStock;
}

async function persistCreatedTeamItem(params: {
  teamId: number;
  payload: ItemWritePayload;
  requestHost?: string | null;
}): Promise<ServiceResult<{ item: ItemDto }>> {
  try {
    const photo = await resolveUploadedItemPhoto({
      teamId: params.teamId,
      photoData: params.payload.photoData,
      requestHost: params.requestHost,
    });
    if (!photo.ok) {
      return photo;
    }

    const stock = openingStock(params.payload);
    if (exceedsMaximumStock(params.payload.maximumStock, stock)) {
      return maximumStockExceededResult({
        itemName: params.payload.name ?? null,
        maximumStock: params.payload.maximumStock,
        currentStock: stock,
      });
    }

    const item = await createItem(
      toCreateItemInput(params.payload, orNull(photo.data), params.teamId)
    );
    return { ok: true, data: { item: toItemDto(item) } };
  } catch (error: unknown) {
    return mapItemWriteConstraintError(
      error,
      "An error occurred while creating the item"
    );
  }
}

export async function createTeamItem(params: {
  teamId: number;
  requestUserId: number | null;
  payload: unknown;
  requestHost?: string | null;
}): Promise<ServiceResult<{ item: ItemDto }>> {
  const parsed = parseItemPayload(params.payload, "create");
  if (!parsed.ok) {
    return {
      ok: false,
      error: validationServiceError(parsed.error),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "item:write",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return {
      ok: false,
      error: authServiceError(auth),
    };
  }

  const schemaError = customFieldsSchemaError(
    parsed.data,
    auth.team?.itemCustomFieldSchema ?? null
  );
  if (schemaError) {
    return schemaError;
  }

  return persistCreatedTeamItem({
    teamId: params.teamId,
    payload: parsed.data,
    requestHost: params.requestHost,
  });
}

export interface UpdateTeamItemInput {
  teamId: number;
  itemId: number;
  requestUserId: number | null;
  payload: unknown;
  requestHost?: string | null;
}

function itemOnTeamError<T>(
  existingItem: { teamId: number } | null,
  teamId: number
): ServiceResult<T> | null {
  if (!existingItem) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.ITEM_NOT_FOUND, "Item not found"),
    };
  }
  if (existingItem.teamId !== teamId) {
    return {
      ok: false,
      error: makeServiceError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Item does not belong to this team"
      ),
    };
  }
  return null;
}

async function persistUpdatedTeamItem(params: {
  teamId: number;
  itemId: number;
  payload: ItemWritePayload;
  existingName: string | null;
  existingStock: number;
  requestHost?: string | null;
}): Promise<ServiceResult<{ item: ItemDto }>> {
  try {
    const photo = await resolveUploadedItemPhoto({
      teamId: params.teamId,
      photoData: params.payload.photoData,
      requestHost: params.requestHost,
    });
    if (!photo.ok) {
      return photo;
    }
    if (exceedsMaximumStock(params.payload.maximumStock, params.existingStock)) {
      return maximumStockExceededResult({
        itemName: params.payload.name ?? params.existingName,
        maximumStock: params.payload.maximumStock,
        currentStock: params.existingStock,
      });
    }

    const item = await updateItem(params.itemId, {
      name: params.payload.name,
      sku: params.payload.sku,
      barcode: params.payload.barcode,
      cost: params.payload.cost,
      price: params.payload.price,
      itemType: params.payload.itemType,
      brand: params.payload.brand,
      photoData: photo.data,
      locationId: params.payload.locationId,
      minimumStock: params.payload.minimumStock,
      maximumStock: params.payload.maximumStock,
      customFields: params.payload.customFields,
    });
    return { ok: true, data: { item: toItemDto(item) } };
  } catch (error: unknown) {
    return mapItemWriteConstraintError(
      error,
      "An error occurred while updating the item"
    );
  }
}

export async function updateTeamItem(
  params: UpdateTeamItemInput
): Promise<ServiceResult<{ item: ItemDto }>> {
  const auth = await authorizeTeamPermission({
    permission: "item:write",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  const existingItem = await getItemById(params.itemId);
  const ownershipError = itemOnTeamError(existingItem, params.teamId);
  if (ownershipError) {
    return ownershipError;
  }

  const parsed = parseItemPayload(params.payload, "update");
  if (!parsed.ok) {
    return { ok: false, error: validationServiceError(parsed.error) };
  }

  const schemaError = customFieldsSchemaError(
    parsed.data,
    auth.team?.itemCustomFieldSchema ?? null,
    Object.keys(existingItem!.customFields ?? {})
  );
  if (schemaError) {
    return schemaError;
  }

  return persistUpdatedTeamItem({
    teamId: params.teamId,
    itemId: params.itemId,
    payload: parsed.data,
    existingName: existingItem!.name,
    existingStock: existingItem!.currentStock || 0,
    requestHost: params.requestHost,
  });
}

export interface DeleteTeamItemInput {
  teamId: number;
  itemId: number;
  requestUserId: number | null;
  forceDeleteWithTransactions?: boolean;
}

export async function deleteTeamItemById(
  params: DeleteTeamItemInput
): Promise<ServiceResult<null>> {
  const auth = await authorizeTeamPermission({
    permission: "item:delete",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  const existingItem = await getItemById(params.itemId);
  if (!existingItem) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.ITEM_NOT_FOUND, "Item not found"),
    };
  }
  if (existingItem.teamId !== params.teamId) {
    return {
      ok: false,
      error: makeServiceError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Item does not belong to this team"
      ),
    };
  }

  const hasTx = await itemHasTransactions(params.itemId);
  if (hasTx) {
    if (params.forceDeleteWithTransactions) {
      try {
        await deleteItemStockTransactions(params.teamId, params.itemId);
      } catch {
        return {
          ok: false,
          error: internalServiceError(
            "An error occurred while deleting item transactions"
          ),
        };
      }
    } else {
      return {
        ok: false,
        error: makeServiceError(
          409,
          ERROR_CODES.VALIDATION_ERROR,
          "Não é possível excluir o item: ele possui histórico de transações de estoque. Remova ou ajuste as transações primeiro."
        ),
      };
    }
  }

  try {
    await deleteItem(params.itemId);
    return { ok: true, data: null };
  } catch {
    return {
      ok: false,
      error: internalServiceError("An error occurred while deleting the item"),
    };
  }
}
