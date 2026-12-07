import { NextRequest } from "next/server";
import { getUserIdFromRequest } from "@/lib/permissions";
import { ERROR_CODES } from "@/lib/errors";
import {
  errorResponse,
  parseRouteParamId,
  serviceErrorResponse,
  successResponse,
} from "@/lib/api-route";
import { internalServiceError } from "@/lib/services/errors";
import {
  createCompanyRoleForTeam,
  listCompanyRolesForTeam,
} from "@/lib/services/company-roles";

function parseTeamIdOrError(id: string) {
  const teamId = parseRouteParamId(id);
  if (teamId === null) {
    return {
      ok: false as const,
      response: errorResponse(undefined, 400, ERROR_CODES.INVALID_TEAM_ID),
    };
  }
  return { ok: true as const, teamId };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const parsed = parseTeamIdOrError(id);
    if (!parsed.ok) return parsed.response;

    const result = await listCompanyRolesForTeam({
      teamId: parsed.teamId,
      requestUserId: getUserIdFromRequest(request),
    });
    if (!result.ok) {
      return serviceErrorResponse(result.error);
    }

    return successResponse({ roles: result.data.roles }, 200);
  } catch (error) {
    console.error("Error listing company roles:", error);
    return serviceErrorResponse(
      internalServiceError("An error occurred while listing company roles")
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const parsed = parseTeamIdOrError(id);
    if (!parsed.ok) return parsed.response;

    const body = await request.json();
    const result = await createCompanyRoleForTeam({
      teamId: parsed.teamId,
      requestUserId: getUserIdFromRequest(request),
      payload: body,
    });
    if (!result.ok) {
      return serviceErrorResponse(result.error);
    }

    return successResponse({ role: result.data.role }, 201);
  } catch (error) {
    console.error("Error creating company role:", error);
    return serviceErrorResponse(
      internalServiceError("An error occurred while creating the company role")
    );
  }
}
