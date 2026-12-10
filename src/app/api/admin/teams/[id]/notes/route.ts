import {
  jsonFromService,
  parseRouteParamId,
  teamIdRoute,
  type TeamIdRouteContext,
} from "@/lib/api-route";
import { updateAdminTeamNote } from "@/lib/services/admin";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

function noteFromBody(body: { note?: unknown }) {
  return typeof body?.note === "string" || body?.note === null ? body.note : null;
}

function adminNoteBody(data: { teamId: number; note: string | null }) {
  return { message: "Admin note updated successfully", teamId: data.teamId, note: data.note };
}

async function updateNote(ctx: TeamIdRouteContext) {
  return jsonFromService(await updateAdminTeamNote({ requestUserId: ctx.requestUserId, teamId: ctx.teamId, note: noteFromBody(await ctx.request.json()) }), adminNoteBody);
}

export const PUT = teamIdRoute(parseTeamRouteId, "An error occurred while updating the admin team note", updateNote);
