import { NextRequest } from "next/server";
import { getUserIdFromRequest } from "@/lib/permissions";
import { ERROR_CODES } from "@/lib/errors";
import { errorResponse, serviceErrorResponse, successResponse } from "@/lib/api-route";
import { parseRouteParamId } from "@/lib/api-route";
import { internalServiceError } from "@/lib/services/errors";
import { isTrustedTeamLabelLogoUrl } from "@/lib/services/item-images";
import { getTeamForUser } from "@/lib/services/teams";

function labelLogoFetchFailed(message: string) {
  return errorResponse(message, 422, ERROR_CODES.LABEL_LOGO_FETCH_FAILED);
}

function imageContentType(headers: Headers | undefined): string | undefined {
  const header = headers?.get("content-type");
  if (!header) {
    return undefined;
  }
  return header.split(";")[0]?.trim();
}

function toImageDataUrl(mimeType: string, base64: string): string {
  return `data:${mimeType};base64,${base64}`;
}

async function pngDataUrlFromBuffer(sourceBuffer: Buffer): Promise<string | null> {
  try {
    const { default: sharp } = await import("sharp");
    const outputBytes = await sharp(sourceBuffer).png().toBuffer();
    return toImageDataUrl("image/png", Buffer.from(outputBytes).toString("base64"));
  } catch {
    return null;
  }
}

function rasterFallbackDataUrl(
  sourceBuffer: Buffer,
  contentType: string | undefined
): string | null {
  if (contentType !== "image/png" && contentType !== "image/jpeg") {
    return null;
  }
  return toImageDataUrl(contentType, sourceBuffer.toString("base64"));
}

async function labelLogoDataUrlFromRemote(
  labelLogoUrl: string,
  requestHost: string | null
) {
  if (!isTrustedTeamLabelLogoUrl(labelLogoUrl, requestHost)) {
    return labelLogoFetchFailed("Label logo URL is not trusted");
  }

  const logoResponse = await fetch(labelLogoUrl);
  if (!logoResponse.ok) {
    return labelLogoFetchFailed("Could not fetch label logo");
  }

  const sourceBuffer = Buffer.from(await logoResponse.arrayBuffer());
  const pngDataUrl = await pngDataUrlFromBuffer(sourceBuffer);
  if (pngDataUrl) {
    return successResponse({ dataUrl: pngDataUrl });
  }

  const fallback = rasterFallbackDataUrl(
    sourceBuffer,
    imageContentType(logoResponse.headers)
  );
  if (fallback) {
    return successResponse({ dataUrl: fallback });
  }

  return labelLogoFetchFailed("Could not process label logo");
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const teamId = parseRouteParamId(id);

    if (teamId === null) {
      return errorResponse("Invalid team ID", 400, ERROR_CODES.VALIDATION_ERROR);
    }

    const teamResult = await getTeamForUser({
      teamId,
      requestUserId: getUserIdFromRequest(request),
    });
    if (!teamResult.ok) {
      return serviceErrorResponse(teamResult.error);
    }

    const labelLogoUrl = teamResult.data.team.labelLogoUrl;
    if (!labelLogoUrl) {
      return errorResponse(
        "Team does not have a label logo",
        404,
        ERROR_CODES.LABEL_LOGO_NOT_FOUND
      );
    }

    if (labelLogoUrl.startsWith("data:image/")) {
      return successResponse({ dataUrl: labelLogoUrl });
    }

    return await labelLogoDataUrlFromRemote(
      labelLogoUrl,
      request.headers.get("host")
    );
  } catch (error) {
    console.error("Error fetching label logo data:", error);
    return serviceErrorResponse(
      internalServiceError("An error occurred while fetching label logo data")
    );
  }
}
