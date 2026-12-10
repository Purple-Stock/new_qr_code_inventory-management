import { parseRouteParamId, teamOriginUrlPost } from "@/lib/api-route";
import { createTeamStripePortalSession } from "@/lib/services/billing";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

export const POST = teamOriginUrlPost(
  parseTeamRouteId,
  createTeamStripePortalSession,
  "Failed to create portal session"
);
