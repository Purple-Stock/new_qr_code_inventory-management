import { type NextRequest } from "next/server";
import { getUserIdFromRequest } from "@/lib/permissions";
import { internalServiceError } from "@/lib/services/errors";
import { serviceErrorResponse, successResponse } from "@/lib/api-route";
import { sendNonSubscriberCampaign } from "@/lib/services/admin";

type NonSubscriberCampaignBody = {
  teamIds?: number[];
  subject?: string;
  message?: string;
  ctaUrl?: string;
  ctaLabel?: string;
};

function campaignTeamIds(teamIds: unknown): number[] {
  if (!Array.isArray(teamIds)) {
    return [];
  }
  return teamIds;
}

function campaignText(value: string | undefined): string {
  return value ?? "";
}

function parseNonSubscriberCampaignBody(body: NonSubscriberCampaignBody | null) {
  if (!body) {
    return {
      teamIds: [] as number[],
      subject: "",
      message: "",
      ctaUrl: undefined as string | undefined,
      ctaLabel: undefined as string | undefined,
    };
  }
  return {
    teamIds: campaignTeamIds(body.teamIds),
    subject: campaignText(body.subject),
    message: campaignText(body.message),
    ctaUrl: body.ctaUrl,
    ctaLabel: body.ctaLabel,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as
      | NonSubscriberCampaignBody
      | null;

    const result = await sendNonSubscriberCampaign({
      requestUserId: getUserIdFromRequest(request),
      ...parseNonSubscriberCampaignBody(body),
    });

    if (!result.ok) {
      return serviceErrorResponse(result.error);
    }

    return successResponse(result.data, 200);
  } catch (error) {
    console.error("Error sending non-subscriber campaign:", error);
    return serviceErrorResponse(
      internalServiceError("An error occurred while sending the non-subscriber campaign")
    );
  }
}
