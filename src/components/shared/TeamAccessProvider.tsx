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

export function QrOnlyRedirect({ children }: { children: ReactNode }) {
  const access = useTeamAccess();
  const pathname = usePathname();
  const router = useRouter();
  const scanPath = access ? `/teams/${access.teamId}/scan` : "";
  const settingsPath = access ? `/teams/${access.teamId}/settings` : "";
  const shouldRedirect =
    Boolean(access?.qrOnly) &&
    pathname !== scanPath &&
    pathname !== settingsPath;

  useEffect(() => {
    if (shouldRedirect) router.replace(scanPath);
  }, [shouldRedirect, scanPath, router]);

  if (shouldRedirect) return null;
  return children;
}
