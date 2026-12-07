"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { TeamMemberRole } from "@/db/schema";
import type { TeamPermission } from "@/lib/team-permissions";

export type TeamAccessValue = {
  qrOnly: boolean;
  permissions: readonly TeamPermission[];
  role: TeamMemberRole;
  teamId: number;
};

const TeamAccessContext = createContext<TeamAccessValue | null>(null);

export function TeamAccessProvider({
  value,
  children,
}: {
  value: TeamAccessValue;
  children: ReactNode;
}) {
  return (
    <TeamAccessContext.Provider value={value}>
      {children}
    </TeamAccessContext.Provider>
  );
}

export function useTeamAccess() {
  return useContext(TeamAccessContext);
}

export function QrOnlyRedirect() {
  const access = useTeamAccess();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!access?.qrOnly) return;
    if (pathname.endsWith("/scan")) return;
    router.replace(`/teams/${access.teamId}/scan`);
  }, [access, pathname, router]);

  return null;
}
