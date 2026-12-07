import { authorizeTeamAccess } from "@/lib/permissions";
import type { EffectiveTeamAccess } from "@/lib/team-permissions";

export async function getTeamMemberEffectiveAccess(
  teamId: number,
  userId: number
): Promise<EffectiveTeamAccess | null> {
  const result = await authorizeTeamAccess({
    teamId,
    requestUserId: userId,
  });
  if (!result.ok) return null;
  return result.access;
}
