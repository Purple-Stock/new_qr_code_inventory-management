import {
  jsonFromService,
  parseRouteParamId,
  teamIdRoute,
  type TeamIdRouteContext,
} from "@/lib/api-route";
import { updateAdminTeamPipelineStatus } from "@/lib/services/admin";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

function statusFromBody(body: { status?: unknown }) {
  return typeof body?.status === "string" ? body.status : "";
}

function adminPipelineBody(data: { teamId: number; status: string }) {
  return { message: "Admin pipeline status updated successfully", teamId: data.teamId, status: data.status };
}

async function updatePipeline(ctx: TeamIdRouteContext) {
  return jsonFromService(await updateAdminTeamPipelineStatus({ requestUserId: ctx.requestUserId, teamId: ctx.teamId, status: statusFromBody(await ctx.request.json()) }), adminPipelineBody);
}

export const PUT = teamIdRoute(parseTeamRouteId, "An error occurred while updating the admin team pipeline status", updatePipeline);
