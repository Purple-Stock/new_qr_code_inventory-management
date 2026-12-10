import type { StockTransactionType } from "@/db/schema";
import {
  isRecord,
  parseNumber,
  parseOptionalInteger,
  parseOptionalTrimmedString,
  type ValidationResult,
} from "@/lib/contracts/parse-helpers";

export type StockTransactionWritePayload = {
  itemId: number;
  transactionType: StockTransactionType;
  quantity: number;
  notes: string | null;
  locationId: number | null;
  sourceLocationId: number | null;
  destinationLocationId: number | null;
  destinationKind: "location" | "team" | "external" | null;
  destinationTeamId: number | null;
  destinationLabel: string | null;
  transferGroupId: string | null;
};

const ALLOWED_TRANSACTION_TYPES: StockTransactionType[] = [
  "stock_in",
  "stock_out",
  "adjust",
  "move",
  "count",
];

function parseRequiredItemAndQuantity(
  body: Record<string, unknown>
): ValidationResult<{ itemId: number; quantity: number }> {
  const itemIdParsed = parseNumber(body.itemId, "itemId");
  const quantityParsed = parseNumber(body.quantity, "quantity");
  if (!itemIdParsed.ok || !quantityParsed.ok) {
    return { ok: false, error: "Missing required fields" };
  }
  if (!Number.isInteger(itemIdParsed.data)) {
    return { ok: false, error: "Missing required fields" };
  }
  if (quantityParsed.data <= 0) {
    return { ok: false, error: "Quantity must be greater than 0" };
  }
  return {
    ok: true,
    data: { itemId: itemIdParsed.data, quantity: quantityParsed.data },
  };
}

function parseTransactionType(
  value: unknown
): ValidationResult<StockTransactionType> {
  if (
    typeof value !== "string" ||
    !ALLOWED_TRANSACTION_TYPES.includes(value as StockTransactionType)
  ) {
    return { ok: false, error: "Missing required fields" };
  }
  return { ok: true, data: value as StockTransactionType };
}

function parseLocationIds(body: Record<string, unknown>): ValidationResult<{
  locationId: number | null;
  sourceLocationId: number | null;
  destinationLocationId: number | null;
  destinationTeamId: number | null;
}> {
  const locationIdParsed = parseOptionalInteger(body.locationId);
  const sourceLocationIdParsed = parseOptionalInteger(body.sourceLocationId);
  const destinationLocationIdParsed = parseOptionalInteger(
    body.destinationLocationId
  );
  const destinationTeamIdParsed = parseOptionalInteger(body.destinationTeamId);
  if (
    !locationIdParsed.ok ||
    !sourceLocationIdParsed.ok ||
    !destinationLocationIdParsed.ok
  ) {
    return { ok: false, error: "Location IDs must be integers" };
  }
  if (!destinationTeamIdParsed.ok) {
    return { ok: false, error: "Destination team ID must be an integer" };
  }
  return {
    ok: true,
    data: {
      locationId: locationIdParsed.data ?? null,
      sourceLocationId: sourceLocationIdParsed.data ?? null,
      destinationLocationId: destinationLocationIdParsed.data ?? null,
      destinationTeamId: destinationTeamIdParsed.data ?? null,
    },
  };
}

function parseDestinationKind(
  value: unknown
): ValidationResult<"location" | "team" | "external" | null> {
  if (value === undefined || value === null || value === "") {
    return { ok: true, data: null };
  }
  if (value !== "location" && value !== "team" && value !== "external") {
    return { ok: false, error: "Invalid destination kind" };
  }
  return { ok: true, data: value };
}

function assertDestinationRequirements(params: {
  destinationKind: "location" | "team" | "external" | null;
  destinationTeamId: number | null;
  destinationLabel: string | null;
}): ValidationResult<null> {
  if (params.destinationKind === "team" && !params.destinationTeamId) {
    return {
      ok: false,
      error: "Destination team is required for team transfer",
    };
  }
  if (params.destinationKind === "external" && !params.destinationLabel) {
    return {
      ok: false,
      error: "Destination label is required for external transfer",
    };
  }
  return { ok: true, data: null };
}

function parseOptionalText(
  value: unknown,
  error: string
): ValidationResult<string | null> {
  const parsed = parseOptionalTrimmedString(value);
  if (!parsed.ok) {
    return { ok: false, error };
  }
  return { ok: true, data: parsed.data ?? null };
}

function parseTransferTextFields(
  body: Record<string, unknown>
): ValidationResult<{
  notes: string | null;
  destinationLabel: string | null;
  transferGroupId: string | null;
}> {
  const notes = parseOptionalText(body.notes, "Notes must be a string");
  if (!notes.ok) {
    return notes;
  }
  const destinationLabel = parseOptionalText(
    body.destinationLabel,
    "Destination label must be a string"
  );
  if (!destinationLabel.ok) {
    return destinationLabel;
  }
  const transferGroupId = parseOptionalText(
    body.transferGroupId,
    "Transfer group ID must be a string"
  );
  if (!transferGroupId.ok) {
    return transferGroupId;
  }
  return {
    ok: true,
    data: {
      notes: notes.data,
      destinationLabel: destinationLabel.data,
      transferGroupId: transferGroupId.data,
    },
  };
}

export function parseStockTransactionPayload(
  body: unknown
): ValidationResult<StockTransactionWritePayload> {
  if (!isRecord(body)) {
    return { ok: false, error: "Invalid request payload" };
  }

  const required = parseRequiredItemAndQuantity(body);
  if (!required.ok) {
    return required;
  }

  const transactionType = parseTransactionType(body.transactionType);
  if (!transactionType.ok) {
    return transactionType;
  }

  const locationIds = parseLocationIds(body);
  if (!locationIds.ok) {
    return locationIds;
  }

  const destinationKind = parseDestinationKind(body.destinationKind);
  if (!destinationKind.ok) {
    return destinationKind;
  }

  const textFields = parseTransferTextFields(body);
  if (!textFields.ok) {
    return textFields;
  }

  const requiredDestination = assertDestinationRequirements({
    destinationKind: destinationKind.data,
    destinationTeamId: locationIds.data.destinationTeamId,
    destinationLabel: textFields.data.destinationLabel,
  });
  if (!requiredDestination.ok) {
    return requiredDestination;
  }

  return {
    ok: true,
    data: {
      itemId: required.data.itemId,
      transactionType: transactionType.data,
      quantity: required.data.quantity,
      notes: textFields.data.notes,
      locationId: locationIds.data.locationId,
      sourceLocationId: locationIds.data.sourceLocationId,
      destinationLocationId: locationIds.data.destinationLocationId,
      destinationKind: destinationKind.data,
      destinationTeamId: locationIds.data.destinationTeamId,
      destinationLabel: textFields.data.destinationLabel,
      transferGroupId: textFields.data.transferGroupId,
    },
  };
}
