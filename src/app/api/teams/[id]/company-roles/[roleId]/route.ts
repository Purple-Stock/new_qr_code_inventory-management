import { NextRequest } from "next/server";
import { getUserIdFromRequest } from "@/lib/permissions";
import { ERROR_CODES } from "@/lib/errors";
import {
  errorResponse,
  parseRouteParamIds,
  serviceErrorResponse,
  successResponse,
} from "@/lib/api-route";
import { internalServiceError } from "@/lib/services/errors";
import {
  deleteCompanyRoleForTeam,
  updateCompanyRoleForTeam,
} from "@/lib/services/company-roles";

function parseTeamRoleIdsOrError(id: string, roleIdParam: string) {
  const { teamId, roleId } = parseRouteParamIds({
    teamId: id,
    roleId: roleIdParam,
  });
  if (teamId === null) {
    return {
      ok: false as const,
      response: errorResponse(undefined, 400, ERROR_CODES.INVALID_TEAM_ID),
    };
  }
  if (roleId === null) {
    return {
      ok: false as const,
      response: errorResponse("Invalid role ID", 400, ERROR_CODES.VALIDATION_ERROR),
    };
  }
  return { ok: true as const, teamId, roleId };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; roleId: string }> }
) {
  try {
    const { id, roleId: roleIdParam } = await params;
    const parsed = parseTeamRoleIdsOrError(id, roleIdParam);
    if (!parsed.ok) return parsed.response;

    const body = await request.json();
    const result = await updateCompanyRoleForTeam({
      teamId: parsed.teamId,
      roleId: parsed.roleId,
      requestUserId: getUserIdFromRequest(request),
      payload: body,
    });
    if (!result.ok) {
      return serviceErrorResponse(result.error);
    }

    return successResponse({ role: result.data.role }, 200);
  } catch (error: unknown) {
    console.error("Error updating company role:", error);
    return serviceErrorResponse(
      internalServiceError("An error occurred while updating the company role")
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; roleId: string }> }
) {
  try {
    const { id, roleId: roleIdParam } = await params;
    const parsed = parseTeamRoleIdsOrError(id, roleIdParam);
    if (!parsed.ok) return parsed.response;

    const result = await deleteCompanyRoleForTeam({
      teamId: parsed.teamId,
      roleId: parsed.roleId,
      requestUserId: getUserIdFromRequest(request),
    });
    if (!result.ok) {
      return serviceErrorResponse(result.error);
    }

    return successResponse({ ok: true }, 200);
  } catch (error: unknown) {
    console.error("Error deleting company role:", error);
    return serviceErrorResponse(
      internalServiceError("An error occurred while deleting the company role")
    );
  }
}
