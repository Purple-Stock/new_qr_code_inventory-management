import { ERROR_CODES, authErrorToCode } from "@/lib/errors";
import type { ErrorCode } from "@/lib/errors";
import type { ServiceError } from "@/lib/services/types";

export function makeServiceError(
  status: number,
  errorCode: ErrorCode,
  error: string
): ServiceError {
  return { status, errorCode, error };
}

export function authServiceError(params: {
  status: number;
  error: string;
}): ServiceError {
  return makeServiceError(
    params.status,
    authErrorToCode(params.error),
    params.error
  );
}

export function validationServiceError(error: string): ServiceError {
  return makeServiceError(400, ERROR_CODES.VALIDATION_ERROR, error);
}

export function conflictValidationServiceError(error: string): ServiceError {
  return makeServiceError(409, ERROR_CODES.VALIDATION_ERROR, error);
}

function conflictServiceError(errorCode: ErrorCode, error: string): ServiceError {
  return makeServiceError(409, errorCode, error);
}

export function itemNotAtSourceLocationServiceError(error: string): ServiceError {
  return conflictServiceError(ERROR_CODES.ITEM_NOT_AT_SOURCE_LOCATION, error);
}

export function itemStockAtAnotherLocationServiceError(error: string): ServiceError {
  return conflictServiceError(ERROR_CODES.ITEM_STOCK_AT_ANOTHER_LOCATION, error);
}

export function itemMaximumStockExceededServiceError(error: string): ServiceError {
  return conflictServiceError(ERROR_CODES.ITEM_MAXIMUM_STOCK_EXCEEDED, error);
}

export function companyRequiredServiceError(): ServiceError {
  return makeServiceError(400, ERROR_CODES.COMPANY_REQUIRED, "Team has no company");
}

export function notFoundServiceError(
  errorCode: ErrorCode,
  error: string
): ServiceError {
  return makeServiceError(404, errorCode, error);
}

export function internalServiceError(error: string): ServiceError {
  return makeServiceError(500, ERROR_CODES.INTERNAL_ERROR, error);
}
