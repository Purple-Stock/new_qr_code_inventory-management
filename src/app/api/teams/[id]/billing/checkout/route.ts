import { parseRouteParamId, teamOriginUrlPost } from "@/lib/api-route";
import { createTeamStripeCheckoutSession } from "@/lib/services/billing";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

export const POST = teamOriginUrlPost(
  parseTeamRouteId,
  createTeamStripeCheckoutSession,
  "Failed to create checkout session"
);
