import {
  createTeamLocation,
  listTeamLocationsForUser,
} from "@/lib/services/locations";
import { parseRouteParamId } from "@/lib/api-route";
import {
  subscribedTeamCreate,
  subscribedTeamGet,
} from "@/lib/api-team-subscription";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

export const GET = subscribedTeamGet(
  parseTeamRouteId,
  listTeamLocationsForUser,
  (data) => ({ locations: data.locations }),
  "An error occurred while fetching locations"
);

export const POST = subscribedTeamCreate(
  parseTeamRouteId,
  (ctx) =>
    createTeamLocation({
      teamId: ctx.teamId,
      requestUserId: ctx.requestUserId,
      payload: ctx.payload,
    }),
  (data) => ({ message: "Location created successfully", location: data.location }),
  "An error occurred while creating the location"
);
