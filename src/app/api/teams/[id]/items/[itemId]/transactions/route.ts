import { parseRouteParamIds } from "@/lib/api-route";
import { listItemTransactionsForUser } from "@/lib/services/transactions";
import { subscribedTeamItemGet } from "@/lib/api-team-subscription";

const parseTeamItemIds = <T extends Record<string, string>>(params: T) =>
  parseRouteParamIds(params);

export const GET = subscribedTeamItemGet(
  parseTeamItemIds,
  listItemTransactionsForUser,
  (data) => ({ transactions: data.transactions }),
  "An error occurred while fetching transactions"
);
