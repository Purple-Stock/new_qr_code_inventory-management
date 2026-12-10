import {
  jsonFromService,
  parseRouteParamId,
  teamIdRoute,
  type TeamIdRouteContext,
} from "@/lib/api-route";
import { deleteTeamAsSuperAdmin, updateTeamAsSuperAdmin } from "@/lib/services/admin";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

function teamUpdatedBody(data: { team: unknown }) {
  return { message: "Team updated successfully", team: data.team };
}

function teamDeletedBody(data: { teamId: number }) {
  return { message: "Team deleted successfully", teamId: data.teamId };
}

async function updateAdminTeam(ctx: TeamIdRouteContext) {
  return jsonFromService(await updateTeamAsSuperAdmin({ requestUserId: ctx.requestUserId, teamId: ctx.teamId, payload: await ctx.request.json().catch(() => null) }), teamUpdatedBody);
}

async function deleteAdminTeam(ctx: TeamIdRouteContext) {
  return jsonFromService(await deleteTeamAsSuperAdmin({ requestUserId: ctx.requestUserId, teamId: ctx.teamId, payload: await ctx.request.json().catch(() => null) }), teamDeletedBody);
}

export const PUT = teamIdRoute(parseTeamRouteId, "An error occurred while updating the team", updateAdminTeam, { includeErrorMessage: true });
export const DELETE = teamIdRoute(parseTeamRouteId, "An error occurred while deleting the team", deleteAdminTeam, { includeErrorMessage: true });
