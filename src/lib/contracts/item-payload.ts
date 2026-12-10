import type { ItemCustomFields } from "@/db/schema";
import {
  applyOptionalImageUrl,
  failIfInvalid,
  isRecord,
  parseNullableNumber,
  parseOptionalInteger,
  parseOptionalNumber,
  parseOptionalTrimmedString,
  parseRequiredTrimmedString,
  skipUndefinedOptionalString,
  type ValidationResult,
} from "@/lib/contracts/parse-helpers";

export type ItemWritePayload = {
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
  maximumStock?: number | null;
  customFields?: ItemCustomFields | null;
};

type ItemMode = "create" | "update";

type ItemFieldReader = (
  body: Record<string, unknown>,
  mode: ItemMode,
  payload: ItemWritePayload
) => ValidationResult<ItemWritePayload>;

function requiredOnCreate(
  mode: ItemMode,
  value: unknown
): boolean {
  return mode === "create" || value !== undefined;
}

function readRequiredOnCreateField(
  key: "name" | "barcode",
  fieldLabel: string,
  requiredError: string
): ItemFieldReader {
  return (body, mode, payload) => {
    if (!requiredOnCreate(mode, body[key])) {
      return { ok: true, data: payload };
    }
    const parsed = parseRequiredTrimmedString(body[key], fieldLabel);
    if (!parsed.ok) {
      return { ok: false, error: requiredError };
    }
    return { ok: true, data: { ...payload, [key]: parsed.data } };
  };
}

function readOptionalStringField(
  key: "sku" | "itemType" | "brand",
  error: string
): ItemFieldReader {
  return (body, _mode, payload) =>
    skipUndefinedOptionalString(body, payload, key, error, (value) => ({
      ...payload,
      [key]: value,
    }));
}

function readPhotoData(body: Record<string, unknown>, _mode: ItemMode, payload: ItemWritePayload) {
  return applyOptionalImageUrl(body.photoData, payload, "Photo data must be a string", "Photo data must be an image data URL or HTTP URL", (photoData) => ({ ...payload, photoData }));
}

function readMoneyField(
  key: "cost" | "price",
  error: string
): ItemFieldReader {
  return (body, _mode, payload) => {
    if (body[key] === undefined) {
      return { ok: true, data: payload };
    }
    const parsed = failIfInvalid(parseNullableNumber(body[key]), error);
    if (!parsed.ok) {
      return parsed;
    }
    return { ok: true, data: { ...payload, [key]: parsed.data ?? null } };
  };
}

function readNumericField(
  key: "locationId" | "initialQuantity" | "currentStock" | "minimumStock" | "maximumStock",
  parse: (value: unknown) => ValidationResult<number | null | undefined>,
  error: string,
  assign: (
    payload: ItemWritePayload,
    value: number | null | undefined
  ) => ItemWritePayload,
  minZeroError?: string
): ItemFieldReader {
  return (body, _mode, payload) => {
    if (body[key] === undefined) {
      return { ok: true, data: payload };
    }
    const parsed = failIfInvalid(parse(body[key]), error);
    if (!parsed.ok) {
      return parsed;
    }
    if (minZeroError && parsed.data != null && parsed.data < 0) {
      return { ok: false, error: minZeroError };
    }
    return { ok: true, data: assign(payload, parsed.data) };
  };
}

function readCustomFields(
  body: Record<string, unknown>,
  _mode: ItemMode,
  payload: ItemWritePayload
): ValidationResult<ItemWritePayload> {
  if (body.customFields === undefined) {
    return { ok: true, data: payload };
  }
  if (body.customFields === null) {
    return { ok: true, data: { ...payload, customFields: null } };
  }
  if (!isRecord(body.customFields)) {
    return { ok: false, error: "Item custom fields must be an object" };
  }
  const parsedCustomFields: ItemCustomFields = {};
  for (const [key, value] of Object.entries(body.customFields)) {
    const normalizedKey = key.trim();
    if (!normalizedKey || typeof value !== "string") {
      return {
        ok: false,
        error: "Item custom fields must contain only string values",
      };
    }
    parsedCustomFields[normalizedKey] = value.trim();
  }
  return { ok: true, data: { ...payload, customFields: parsedCustomFields } };
}

const ITEM_FIELD_READERS: ItemFieldReader[] = [
  readRequiredOnCreateField("name", "Item name", "Item name is required"),
  readRequiredOnCreateField("barcode", "Barcode", "Barcode is required"),
  readOptionalStringField("sku", "SKU must be a string"),
  readOptionalStringField("itemType", "Item type must be a string"),
  readOptionalStringField("brand", "Brand must be a string"),
  readPhotoData,
  readMoneyField("cost", "Cost must be a valid number"),
  readMoneyField("price", "Price must be a valid number"),
  readNumericField(
    "locationId",
    parseOptionalInteger,
    "Location ID must be an integer",
    (payload, value) => ({ ...payload, locationId: value ?? null })
  ),
  readNumericField(
    "initialQuantity",
    parseOptionalNumber,
    "Initial quantity must be a valid number",
    (payload, value) => ({ ...payload, initialQuantity: value ?? 0 })
  ),
  readNumericField(
    "currentStock",
    parseOptionalNumber,
    "Current stock must be a valid number",
    (payload, value) => ({ ...payload, currentStock: value ?? undefined })
  ),
  readNumericField(
    "minimumStock",
    parseOptionalNumber,
    "Minimum stock must be a valid number",
    (payload, value) => ({ ...payload, minimumStock: value ?? 0 }),
    "Minimum stock must be zero or greater"
  ),
  readNumericField(
    "maximumStock",
    parseNullableNumber,
    "Maximum stock must be a valid number",
    (payload, value) => ({ ...payload, maximumStock: value ?? null }),
    "Maximum stock must be zero or greater"
  ),
  readCustomFields,
];

export function parseItemPayload(
  body: unknown,
  mode: ItemMode
): ValidationResult<ItemWritePayload> {
  if (!isRecord(body)) {
    return { ok: false, error: "Invalid request payload" };
  }

  let payload: ItemWritePayload = {};
  for (const read of ITEM_FIELD_READERS) {
    const next = read(body, mode, payload);
    if (!next.ok) {
      return next;
    }
    payload = next.data;
  }
  return { ok: true, data: payload };
}
