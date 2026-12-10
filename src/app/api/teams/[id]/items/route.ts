import { revalidatePath } from "next/cache";
import { createTeamItem, listTeamItemsForUser } from "@/lib/services/items";
import { parseRouteParamId } from "@/lib/api-route";
import {
  subscribedTeamCreate,
  subscribedTeamGet,
} from "@/lib/api-team-subscription";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

export const GET = subscribedTeamGet(
  parseTeamRouteId,
  listTeamItemsForUser,
  (data) => ({ items: data.items }),
  "An error occurred while fetching items"
);

export const POST = subscribedTeamCreate(
  parseTeamRouteId,
  (ctx) =>
    createTeamItem({
      teamId: ctx.teamId,
      requestUserId: ctx.requestUserId,
      payload: ctx.payload,
      requestHost: ctx.request.headers.get("x-forwarded-host") || ctx.request.headers.get("host"),
    }),
  (data) => ({ message: "Item created successfully", item: data.item }),
  "An error occurred while creating the item",
  (ctx) => revalidatePath(`/teams/${ctx.teamId}/items`)
);
