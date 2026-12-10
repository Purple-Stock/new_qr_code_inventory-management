import {
  jsonFromService,
  parseRouteParamId,
  teamIdRoute,
  type TeamIdRouteContext,
} from "@/lib/api-route";
import {
  deleteUserAsSuperAdmin,
  updateUserAsSuperAdmin,
} from "@/lib/services/admin";

const parseUserRouteId = (value: string) => parseRouteParamId(value);

function userUpdatedBody(data: { user: unknown }) {
  return { message: "User updated successfully", user: data.user };
}

function userDeletedBody(data: { userId: number }) {
  return { message: "User deleted successfully", userId: data.userId };
}

async function updateAdminUser(ctx: TeamIdRouteContext) {
  return jsonFromService(await updateUserAsSuperAdmin({ requestUserId: ctx.requestUserId, userId: ctx.teamId, payload: await ctx.request.json().catch(() => null) }), userUpdatedBody);
}

async function deleteAdminUser(ctx: TeamIdRouteContext) {
  return jsonFromService(await deleteUserAsSuperAdmin({ requestUserId: ctx.requestUserId, userId: ctx.teamId }), userDeletedBody);
}

export const PUT = teamIdRoute(parseUserRouteId, "An error occurred while updating the user", updateAdminUser, { invalidId: "Invalid user ID", includeErrorMessage: true });
export const DELETE = teamIdRoute(parseUserRouteId, "An error occurred while deleting the user", deleteAdminUser, { invalidId: "Invalid user ID", includeErrorMessage: true });
