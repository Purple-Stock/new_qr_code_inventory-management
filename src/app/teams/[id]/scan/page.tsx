import { notFound, redirect } from "next/navigation";
import { requirePageUserId } from "@/lib/page-session";
import { getTeamBasicData, getTeamItemsData } from "@/lib/services/team-dashboard";
import { getTeamMemberEffectiveAccess } from "@/lib/services/team-access";
import { ScanPageClient } from "./_components/ScanPageClient";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ScanPage({ params }: PageProps) {
  const LOCAL_LOOKUP_ITEM_LIMIT = 1500;
  const { id } = await params;
  const teamId = Number.parseInt(id, 10);

  if (Number.isNaN(teamId)) {
    notFound();
  }

  const requestUserId = await requirePageUserId();
  const access = await getTeamMemberEffectiveAccess(teamId, requestUserId);
  if (!access) {
    notFound();
  }

  const { team, subscriptionRequired } = await getTeamBasicData(teamId, {
    requestUserId,
  });
  if (subscriptionRequired) {
    redirect(`/teams/${teamId}/settings?billing=required`);
  }

  if (!team) {
    notFound();
  }

  const preferServerLookup = (team.itemCount ?? 0) > LOCAL_LOOKUP_ITEM_LIMIT;
  let lookupItems: Array<{
    id: number;
    name: string | null;
    sku: string | null;
    barcode: string | null;
    currentStock: number | null;
    locationId: number | null;
    locationName: string | null;
    photoData: string | null;
    customFields: Record<string, string> | null;
  }> = [];

  if (!preferServerLookup) {
    const { items } = await getTeamItemsData(teamId, { requestUserId });
    lookupItems = items.map((item) => ({
      id: item.id,
      name: item.name,
      sku: item.sku,
      barcode: item.barcode,
      currentStock: item.currentStock,
      locationId: item.locationId ?? null,
      locationName: item.locationName ?? null,
      photoData: item.photoData ?? null,
      customFields: item.customFields ?? null,
    }));
  }

  return (
    <ScanPageClient
      team={team}
      initialItems={lookupItems}
      preferServerLookup={preferServerLookup}
      qrOnly={access.qrOnly === true}
    />
  );
}
