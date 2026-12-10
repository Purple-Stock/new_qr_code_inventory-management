import { parseRouteParamId, teamJsonServicePost } from "@/lib/api-route";
import { activateTeamManualBilling } from "@/lib/services/billing";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

export const POST = teamJsonServicePost(
  parseTeamRouteId,
  activateTeamManualBilling,
  "Failed to activate manual team billing"
);
