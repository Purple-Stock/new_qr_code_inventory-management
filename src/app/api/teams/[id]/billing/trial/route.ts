import { parseRouteParamId, teamJsonServicePost } from "@/lib/api-route";
import { grantTeamManualTrial } from "@/lib/services/billing";

const parseTeamRouteId = (value: string) => parseRouteParamId(value);

export const POST = teamJsonServicePost(
  parseTeamRouteId,
  grantTeamManualTrial,
  "Failed to grant team manual trial"
);
