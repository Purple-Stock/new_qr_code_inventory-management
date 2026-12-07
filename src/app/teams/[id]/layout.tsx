import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requirePageUserId } from "@/lib/page-session";
import { getTeamMemberEffectiveAccess } from "@/lib/services/team-access";
import {
  QrOnlyRedirect,
  TeamAccessProvider,
} from "@/components/shared/TeamAccessProvider";

export const dynamic = "force-dynamic";

export default async function TeamIdLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const teamId = Number.parseInt(id, 10);
  if (Number.isNaN(teamId)) notFound();
  const userId = await requirePageUserId();
  const access = await getTeamMemberEffectiveAccess(teamId, userId);
  if (!access) notFound();
  return (
    <TeamAccessProvider
      value={{
        qrOnly: access.qrOnly,
        permissions: access.permissions,
        role: access.role,
        teamId,
      }}
    >
      <QrOnlyRedirect>{children}</QrOnlyRedirect>
    </TeamAccessProvider>
  );
}
