import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ERROR_CODES, errorPayload } from "@/lib/errors";
import { getUserIdFromRequest } from "@/lib/permissions";
import type { ServiceError, ServiceResult } from "@/lib/services/types";
import type { ErrorCode } from "@/lib/errors";

export function successResponse<T>(payload: T, status = 200) {
  return NextResponse.json(payload, { status });
}

export function binaryResponse(body: Uint8Array, contentType: string) {
  return new NextResponse(Buffer.from(body), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

export function serviceErrorResponse(error: ServiceError) {
  return NextResponse.json(errorPayload(error.errorCode, error.error), {
    status: error.status,
  });
}

export function internalErrorResponse(message: string) {
  return NextResponse.json(errorPayload(ERROR_CODES.INTERNAL_ERROR, message), {
    status: 500,
  });
}

export function errorResponse(
  message: string | undefined,
  status: number,
  errorCode?: ErrorCode
) {
  if (errorCode) {
    return NextResponse.json(errorPayload(errorCode, message), { status });
  }
  return NextResponse.json({ error: message }, { status });
}

export function parseRouteParamId(value: string): number | null {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export function parseRouteParamIds<T extends Record<string, string>>(
  params: T
): { [K in keyof T]: number | null } {
  const parsed = {} as { [K in keyof T]: number | null };

  for (const [key, value] of Object.entries(params)) {
    parsed[key as keyof T] = parseRouteParamId(value);
  }

  return parsed;
}

export function jsonFromService<T>(
  result: ServiceResult<T>,
  body: (data: T) => unknown,
  status = 200
) {
  if (!result.ok) {
    return serviceErrorResponse(result.error);
  }
  return successResponse(body(result.data), status);
}

type TeamIdParams = { params: Promise<{ id: string }> };
type TeamItemParams = { params: Promise<{ id: string; itemId: string }> };

export type TeamIdRouteContext = {
  request: NextRequest;
  teamId: number;
  requestUserId: number | null;
};

export type TeamItemRouteContext = {
  request: NextRequest;
  teamId: number;
  itemId: number;
  requestUserId: number | null;
};

async function withCaughtRoute(
  failMessage: string,
  includeErrorMessage: boolean,
  run: () => Promise<Response>
): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    console.error(failMessage, error);
    if (!includeErrorMessage) {
      return internalErrorResponse(failMessage);
    }
    const detail = error instanceof Error ? error.message : String(error);
    return internalErrorResponse(`${failMessage}: ${detail}`);
  }
}

export function teamIdRoute(
  parseId: (value: string) => number | null,
  failMessage: string,
  run: (ctx: TeamIdRouteContext) => Promise<Response>,
  options?: { invalidId?: string; includeErrorMessage?: boolean }
) {
  return async (request: NextRequest, context: TeamIdParams) =>
    withCaughtRoute(failMessage, options?.includeErrorMessage === true, async () => {
      const teamId = parseId((await context.params).id);
      if (teamId === null) {
        return errorResponse(
          options?.invalidId ?? "Invalid team ID",
          400,
          ERROR_CODES.VALIDATION_ERROR
        );
      }
      return run({
        request,
        teamId,
        requestUserId: getUserIdFromRequest(request),
      });
    });
}

export function teamOriginUrlPost(
  parseId: (value: string) => number | null,
  run: (ctx: {
    teamId: number;
    requestUserId: number | null;
    origin: string | null;
  }) => Promise<ServiceResult<{ url: string }>>,
  failMessage: string
) {
  return teamIdRoute(parseId, failMessage, async (ctx) =>
    jsonFromService(
      await run({
        teamId: ctx.teamId,
        requestUserId: ctx.requestUserId,
        origin: ctx.request.headers.get("origin"),
      }),
      (data) => ({ url: data.url })
    )
  );
}

export function teamJsonServicePost<T>(
  parseId: (value: string) => number | null,
  run: (ctx: {
    teamId: number;
    requestUserId: number | null;
    payload: unknown;
  }) => Promise<ServiceResult<T>>,
  failMessage: string
) {
  return teamIdRoute(parseId, failMessage, async (ctx) =>
    jsonFromService(
      await run({
        teamId: ctx.teamId,
        requestUserId: ctx.requestUserId,
        payload: await ctx.request.json(),
      }),
      (data) => data
    )
  );
}

export function teamItemRoute(
  parseIds: typeof parseRouteParamIds,
  failMessage: string,
  run: (ctx: TeamItemRouteContext) => Promise<Response>
) {
  return async (request: NextRequest, context: TeamItemParams) =>
    withCaughtRoute(failMessage, false, async () => {
      const raw = await context.params;
      const { teamId, itemId } = parseIds({ teamId: raw.id, itemId: raw.itemId });
      if (teamId === null || itemId === null) {
        return errorResponse(
          "Invalid team ID or item ID",
          400,
          ERROR_CODES.VALIDATION_ERROR
        );
      }
      return run({
        request,
        teamId,
        itemId,
        requestUserId: getUserIdFromRequest(request),
      });
    });
}
