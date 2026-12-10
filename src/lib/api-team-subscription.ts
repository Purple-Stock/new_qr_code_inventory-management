import type { NextRequest } from "next/server";
import { ERROR_CODES } from "@/lib/errors";
import { authorizeTeamAccess } from "@/lib/permissions";
import {
  jsonFromService,
  parseRouteParamIds,
  teamIdRoute,
  teamItemRoute,
  type TeamIdRouteContext,
  type TeamItemRouteContext,
} from "@/lib/api-route";
import { serviceErrorResponse } from "@/lib/api-route";
import { authServiceError, makeServiceError } from "@/lib/services/errors";
import { hasActiveTeamSubscription } from "@/lib/services/subscription-access";
import type { ServiceResult } from "@/lib/services/types";

export async function ensureTeamHasActiveSubscription(params: {
  teamId: number;
  requestUserId: number | null;
}): Promise<{ ok: true; requestUserId: number } | { ok: false; response: Response }> {
  const access = await authorizeTeamAccess({
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!access.ok) {
    return { ok: false, response: serviceErrorResponse(authServiceError(access)) };
  }

  if (!access.team || !access.user) {
    return {
      ok: false,
      response: serviceErrorResponse(
        makeServiceError(500, ERROR_CODES.INTERNAL_ERROR, "Failed to resolve team access context")
      ),
    };
  }

  if (!hasActiveTeamSubscription(access.team)) {
    return {
      ok: false,
      response: serviceErrorResponse(
        makeServiceError(403, ERROR_CODES.FORBIDDEN, "Active subscription required")
      ),
    };
  }

  return { ok: true, requestUserId: access.user.id };
}

async function withActiveSubscription(
  ctx: { teamId: number; requestUserId: number | null },
  run: (requestUserId: number) => Promise<Response>
): Promise<Response> {
  const access = await ensureTeamHasActiveSubscription({
    teamId: ctx.teamId,
    requestUserId: ctx.requestUserId,
  });
  if (!access.ok) {
    return access.response;
  }
  return run(access.requestUserId);
}

export function subscribedTeamGet<T>(
  parseId: (value: string) => number | null,
  run: (ctx: { teamId: number; requestUserId: number }) => Promise<ServiceResult<T>>,
  body: (data: T) => unknown,
  failMessage: string
) {
  return teamIdRoute(parseId, failMessage, async (ctx: TeamIdRouteContext) =>
    withActiveSubscription(ctx, async (requestUserId) =>
      jsonFromService(await run({ teamId: ctx.teamId, requestUserId }), body)
    )
  );
}

export function subscribedTeamCreate<T>(
  parseId: (value: string) => number | null,
  run: (ctx: {
    teamId: number;
    requestUserId: number;
    payload: unknown;
    request: NextRequest;
  }) => Promise<ServiceResult<T>>,
  body: (data: T) => unknown,
  failMessage: string,
  onSuccess?: (ctx: { teamId: number }) => void
) {
  return teamIdRoute(parseId, failMessage, async (ctx: TeamIdRouteContext) =>
    withActiveSubscription(ctx, async (requestUserId) => {
      const result = await run({
        teamId: ctx.teamId,
        requestUserId,
        payload: await ctx.request.json(),
        request: ctx.request,
      });
      if (result.ok) {
        onSuccess?.({ teamId: ctx.teamId });
      }
      return jsonFromService(result, body, 201);
    })
  );
}

export function subscribedTeamItemGet<T>(
  parseIds: typeof parseRouteParamIds,
  run: (ctx: {
    teamId: number;
    itemId: number;
    requestUserId: number;
  }) => Promise<ServiceResult<T>>,
  body: (data: T) => unknown,
  failMessage: string
) {
  return teamItemRoute(parseIds, failMessage, async (ctx: TeamItemRouteContext) =>
    withActiveSubscription(ctx, async (requestUserId) =>
      jsonFromService(
        await run({ teamId: ctx.teamId, itemId: ctx.itemId, requestUserId }),
        body
      )
    )
  );
}
