import { getItemById } from "@/lib/db/items";
import { createStockTransaction } from "@/lib/db/stock-transactions";
import { notifyIfMinimumStockCrossed } from "@/lib/services/low-stock-alert";
import { getTeamWithStats } from "@/lib/db/teams";
import { ERROR_CODES } from "@/lib/errors";
import { getErrorMessage } from "@/lib/error-utils";
import { authorizeTeamPermission } from "@/lib/permissions";
import { stockPermissionForTransactionType } from "@/lib/team-permissions";
import { parseStockTransactionPayload } from "@/lib/contracts/schemas";
import type { StockTransactionWritePayload } from "@/lib/contracts/stock-transaction-payload";
import type { ServiceResult, StockTransactionDto } from "@/lib/services/types";
import type { Item } from "@/db/schema";
import type { TeamPermission } from "@/lib/team-permissions";
import {
  authServiceError,
  internalServiceError,
  itemMaximumStockExceededServiceError,
  itemNotAtSourceLocationServiceError,
  itemStockAtAnotherLocationServiceError,
  makeServiceError,
  notFoundServiceError,
  validationServiceError,
} from "@/lib/services/errors";
import { ItemNotAtSourceLocationError } from "@/lib/db/item-not-at-source-location-error";
import {
  ItemMaximumStockExceededError,
  ItemStockAtAnotherLocationError,
} from "@/lib/db/item-stock-conflict-errors";
import { deleteStockTransaction } from "@/lib/db/stock-transactions";
import { toStockTransactionDto } from "@/lib/services/mappers";

function ledgerLocationIds(payload: StockTransactionWritePayload): {
  sourceLocationId: number | null;
  destinationLocationId: number | null;
} {
  if (payload.transactionType === "stock_out") {
    return {
      sourceLocationId: payload.sourceLocationId ?? payload.locationId ?? null,
      destinationLocationId: payload.destinationLocationId ?? null,
    };
  }
  return {
    sourceLocationId: payload.sourceLocationId ?? null,
    destinationLocationId:
      payload.destinationLocationId ?? payload.locationId ?? null,
  };
}

async function authorizeTeamTransferDestination(params: {
  sourceTeam: { companyId: number | null };
  payload: StockTransactionWritePayload;
  stockPermission: TeamPermission;
  requestUserId: number | null;
}): Promise<ServiceResult<null>> {
  if (params.payload.destinationKind !== "team") {
    return { ok: true, data: null };
  }
  const destinationTeamId = params.payload.destinationTeamId;
  if (!destinationTeamId) {
    return {
      ok: false,
      error: validationServiceError(
        "Destination team is required for team transfer"
      ),
    };
  }

  const destinationTeam = await getTeamWithStats(destinationTeamId);
  if (!destinationTeam) {
    return {
      ok: false,
      error: validationServiceError("Destination team not found"),
    };
  }

  if (
    !params.sourceTeam.companyId ||
    !destinationTeam.companyId ||
    params.sourceTeam.companyId !== destinationTeam.companyId
  ) {
    return {
      ok: false,
      error: validationServiceError(
        "Destination team must belong to the same company"
      ),
    };
  }

  const destinationAuth = await authorizeTeamPermission({
    permission: params.stockPermission,
    teamId: destinationTeamId,
    requestUserId: params.requestUserId,
  });
  if (!destinationAuth.ok) {
    return { ok: false, error: authServiceError(destinationAuth) };
  }
  return { ok: true, data: null };
}

function pickItemValue<K extends keyof Item>(
  itemAfter: Item | null,
  itemBefore: Item,
  key: K
): Item[K] {
  if (!itemAfter) {
    return itemBefore[key];
  }
  const afterValue = itemAfter[key];
  if (afterValue == null) {
    return itemBefore[key];
  }
  return afterValue;
}

function stockOrZero(value: number | null | undefined): number {
  return value ?? 0;
}

function nextStockAfterWrite(itemBefore: Item, itemAfter: Item | null): number {
  if (itemAfter && itemAfter.currentStock != null) {
    return itemAfter.currentStock;
  }
  return stockOrZero(itemBefore.currentStock);
}

function lowStockAlertFields(itemBefore: Item, itemAfter: Item | null) {
  return {
    itemName: pickItemValue(itemAfter, itemBefore, "name"),
    itemSku: pickItemValue(itemAfter, itemBefore, "sku"),
    previousStock: stockOrZero(itemBefore.currentStock),
    nextStock: nextStockAfterWrite(itemBefore, itemAfter),
    minimumStock: pickItemValue(itemAfter, itemBefore, "minimumStock"),
  };
}

async function notifyAfterStockWrite(params: {
  teamId: number;
  itemBefore: Item | null;
  itemId: number;
}): Promise<void> {
  if (!params.itemBefore) {
    return;
  }
  const itemAfter = await getItemById(params.itemId);
  await notifyIfMinimumStockCrossed({
    teamId: params.teamId,
    ...lowStockAlertFields(params.itemBefore, itemAfter),
  }).catch((error) => {
    console.error("Low-stock alert failed", {
      teamId: params.teamId,
      error,
    });
  });
}

function mapCreateStockTransactionError(
  error: unknown
): ServiceResult<{ transaction: StockTransactionDto }> {
  if (error instanceof ItemNotAtSourceLocationError) {
    return {
      ok: false,
      error: itemNotAtSourceLocationServiceError(error.message),
    };
  }
  if (error instanceof ItemStockAtAnotherLocationError) {
    return {
      ok: false,
      error: itemStockAtAnotherLocationServiceError(error.message),
    };
  }
  if (error instanceof ItemMaximumStockExceededError) {
    return {
      ok: false,
      error: itemMaximumStockExceededServiceError(error.message),
    };
  }
  return {
    ok: false,
    error: internalServiceError(
      getErrorMessage(
        error,
        "An error occurred while creating stock transaction"
      )
    ),
  };
}

export async function createTeamStockTransaction(params: {
  teamId: number;
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ transaction: StockTransactionDto }>> {
  const team = await getTeamWithStats(params.teamId);
  if (!team) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  const parsed = parseStockTransactionPayload(params.payload);
  if (!parsed.ok) {
    return { ok: false, error: validationServiceError(parsed.error) };
  }
  const payload = parsed.data;

  const stockPermission = stockPermissionForTransactionType(
    payload.transactionType
  );
  if (!stockPermission) {
    return {
      ok: false,
      error: validationServiceError("Unsupported transaction type"),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: stockPermission,
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }
  if (!auth.user) {
    return {
      ok: false,
      error: {
        status: 401,
        errorCode: ERROR_CODES.USER_NOT_AUTHENTICATED,
        error: "User not authenticated",
      },
    };
  }

  const destinationAuth = await authorizeTeamTransferDestination({
    sourceTeam: team,
    payload,
    stockPermission,
    requestUserId: params.requestUserId,
  });
  if (!destinationAuth.ok) {
    return destinationAuth;
  }

  try {
    const itemBefore = await getItemById(payload.itemId);
    const transaction = await createStockTransaction({
      itemId: payload.itemId,
      teamId: params.teamId,
      transactionType: payload.transactionType,
      quantity: payload.quantity,
      notes: payload.notes,
      userId: auth.user.id,
      ...ledgerLocationIds(payload),
      destinationKind: payload.destinationKind,
      destinationLabel: payload.destinationLabel,
      destinationTeamId: payload.destinationTeamId,
      transferGroupId: payload.transferGroupId,
    });

    await notifyAfterStockWrite({
      teamId: params.teamId,
      itemBefore,
      itemId: payload.itemId,
    });

    return {
      ok: true,
      data: { transaction: toStockTransactionDto(transaction) },
    };
  } catch (error: unknown) {
    return mapCreateStockTransactionError(error);
  }
}

export async function deleteTeamTransaction(params: {
  teamId: number;
  transactionId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<null>> {
  const team = await getTeamWithStats(params.teamId);
  if (!team) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "transaction:delete",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  try {
    const deleted = await deleteStockTransaction(
      params.transactionId,
      params.teamId
    );
    if (!deleted) {
      return {
        ok: false,
        error: makeServiceError(
          404,
          ERROR_CODES.VALIDATION_ERROR,
          "Transaction not found"
        ),
      };
    }
    return { ok: true, data: null };
  } catch {
    return {
      ok: false,
      error: internalServiceError(
        "An error occurred while deleting transaction"
      ),
    };
  }
}
