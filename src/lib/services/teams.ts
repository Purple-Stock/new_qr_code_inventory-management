import {
  countTeamsForCompany,
  createTeam,
  deleteTeam,
  getTeamWithStats,
  getUserTeamsWithStats,
  startSignupManualTrial,
  updateTeam,
  updateTeamAndCompanyLabelSettings,
} from "@/lib/db/teams";
import { TEAM_SIGNUP_TRIAL_DAYS } from "@/lib/stripe";
import {
  ensureActiveCompanyForUser,
  getActiveCompanyIdForUser,
  updateCompanyName,
} from "@/lib/db/companies";
import { ERROR_CODES } from "@/lib/errors";
import { isUniqueConstraintError } from "@/lib/error-utils";
import {
  authorizePermission,
  authorizeTeamAccess,
  authorizeTeamPermission,
} from "@/lib/permissions";
import {
  parseTeamCreatePayload,
  parseTeamUpdatePayload,
  type TeamUpdatePayload,
} from "@/lib/contracts/schemas";
import { mapImageUploadError } from "@/lib/image-upload-error";
import { uploadTeamLabelLogoToS3 } from "@/lib/services/item-images";
import type { ServiceResult, TeamDto } from "@/lib/services/types";
import {
  makeServiceError,
  authServiceError,
  conflictValidationServiceError,
  internalServiceError,
  notFoundServiceError,
  validationServiceError,
} from "@/lib/services/errors";
import { toTeamDto } from "@/lib/services/mappers";
import type { Team } from "@/db/schema";

const SIGNUP_TRIAL_MS = TEAM_SIGNUP_TRIAL_DAYS * 24 * 60 * 60 * 1000;

async function maybeStartSignupTrial(team: Team, companyId: number): Promise<Team> {
  const companyTeamCount = await countTeamsForCompany(companyId);
  if (companyTeamCount !== 1) {
    return team;
  }
  return startSignupManualTrial(team.id, new Date(Date.now() + SIGNUP_TRIAL_MS));
}

const BLOCKED_TEAM_DELETE_SUBSCRIPTION_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "canceling",
]);

function validateNoInPlaceCustomFieldKeyRename(params: {
  previousSchema: { key: string; label: string; active: boolean }[] | null | undefined;
  nextSchema: { key: string; label: string; active: boolean }[] | null | undefined;
}): string | null {
  if (!params.previousSchema || !params.nextSchema) {
    return null;
  }

  const previousKeys = new Set(params.previousSchema.map((entry) => entry.key).filter(Boolean));
  const nextKeys = new Set(params.nextSchema.map((entry) => entry.key).filter(Boolean));
  const removedKeys = [...previousKeys].filter((key) => !nextKeys.has(key));
  const addedKeys = [...nextKeys].filter((key) => !previousKeys.has(key));

  if (removedKeys.length > 0 && addedKeys.length > 0) {
    return "Custom field key rename is not supported. Keep existing keys immutable and change only labels/active state.";
  }
  return null;
}

type TeamWithStats = NonNullable<Awaited<ReturnType<typeof getTeamWithStats>>>;
type TeamOnlyUpdateFields = Omit<TeamUpdatePayload, "companyName">;

function mapTeamUpdateError(error: unknown) {
  if (isUniqueConstraintError(error)) {
    return conflictValidationServiceError("A team with this name already exists");
  }
  return internalServiceError("An error occurred while updating the team");
}

function customFieldSchemaRenameError(
  existingTeam: TeamWithStats,
  nextSchema: TeamUpdatePayload["itemCustomFieldSchema"]
): ServiceResult<null> {
  const customFieldSchemaError = validateNoInPlaceCustomFieldKeyRename({
    previousSchema: existingTeam.itemCustomFieldSchema ?? null,
    nextSchema: nextSchema ?? null,
  });
  if (customFieldSchemaError) {
    return {
      ok: false,
      error: validationServiceError(customFieldSchemaError),
    };
  }
  return { ok: true, data: null };
}

async function uploadLabelLogoIfDataUrl(params: {
  teamId: number;
  logoUrl: string | null | undefined;
  requestHost?: string | null;
}): Promise<ServiceResult<string | null | undefined>> {
  const logoUrl = params.logoUrl;
  if (typeof logoUrl !== "string" || !logoUrl.startsWith("data:image/")) {
    return { ok: true, data: logoUrl };
  }
  try {
    const uploaded = await uploadTeamLabelLogoToS3({
      teamId: params.teamId,
      dataUrl: logoUrl,
      runtimeHost: params.requestHost,
    });
    return { ok: true, data: uploaded };
  } catch (error) {
    return {
      ok: false,
      error: validationServiceError(mapImageUploadError(error)),
    };
  }
}

function teamPayloadWithLogo(
  teamOnlyFields: TeamOnlyUpdateFields,
  logoUrl: string | null | undefined
): TeamOnlyUpdateFields {
  return {
    ...teamOnlyFields,
    ...(logoUrl !== undefined ? { labelLogoUrl: logoUrl } : {}),
  };
}

async function applyTeamUpdatePayload(params: {
  teamId: number;
  companyId: number | null;
  companyName: string | undefined;
  payloadWithLogo: TeamOnlyUpdateFields;
}): Promise<ServiceResult<null>> {
  if (params.companyName !== undefined) {
    if (!params.companyId) {
      return {
        ok: false,
        error: validationServiceError("Team is not linked to a company"),
      };
    }
    await updateTeamAndCompanyLabelSettings(params.teamId, params.companyId, {
      companyName: params.companyName,
      team: params.payloadWithLogo,
    });
    return { ok: true, data: null };
  }
  if (Object.keys(params.payloadWithLogo).length > 0) {
    await updateTeam(params.teamId, params.payloadWithLogo);
  }
  return { ok: true, data: null };
}

export async function createTeamForUser(params: {
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ team: TeamDto }>> {
  const parsed = parseTeamCreatePayload(params.payload);
  if (!parsed.ok) {
    return { ok: false, error: validationServiceError(parsed.error) };
  }

  if (!params.requestUserId) {
    return {
      ok: false,
      error: {
        status: 401,
        errorCode: ERROR_CODES.USER_NOT_AUTHENTICATED,
        error: "User not authenticated",
      },
    };
  }

  const auth = await authorizePermission({
    permission: "team:create",
    targetUserId: params.requestUserId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  let companyId = await getActiveCompanyIdForUser(params.requestUserId);
  if (!companyId) {
    companyId = await ensureActiveCompanyForUser(params.requestUserId);
  }

  try {
    const team = await createTeam({
      name: parsed.data.name,
      notes: parsed.data.notes,
      userId: params.requestUserId,
      companyId,
    });
    const createdTeam = await maybeStartSignupTrial(team, companyId);
    return { ok: true, data: { team: toTeamDto(createdTeam) } };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return {
        ok: false,
        error: conflictValidationServiceError("A team with this name already exists"),
      };
    }
    return {
      ok: false,
      error: internalServiceError("An error occurred while creating the team"),
    };
  }
}

export async function getUserTeamsForUser(params: {
  requestUserId: number | null;
}): Promise<ServiceResult<{ teams: TeamDto[] }>> {
  if (!params.requestUserId) {
    return {
      ok: false,
      error: {
        status: 401,
        errorCode: ERROR_CODES.USER_NOT_AUTHENTICATED,
        error: "User not authenticated",
      },
    };
  }

  try {
    const teams = await getUserTeamsWithStats(params.requestUserId);
    return { ok: true, data: { teams: teams.map(toTeamDto) } };
  } catch {
    return {
      ok: false,
      error: internalServiceError("An error occurred while fetching teams"),
    };
  }
}

export async function getTeamForUser(params: {
  teamId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<{ team: TeamDto }>> {
  const auth = await authorizeTeamAccess({
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  const team = auth.team;
  if (!team) {
    return {
      ok: false,
      error: internalServiceError("An error occurred while fetching team"),
    };
  }

  return { ok: true, data: { team: toTeamDto(team) } };
}

export interface UpdateTeamDetailsInput {
  teamId: number;
  requestUserId: number | null;
  payload: unknown;
  requestHost?: string | null;
}

export async function updateTeamDetails(
  params: UpdateTeamDetailsInput
): Promise<ServiceResult<{ team: TeamDto }>> {
  const existingTeam = await getTeamWithStats(params.teamId);
  if (!existingTeam) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "team:update",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return {
      ok: false,
      error: authServiceError(auth),
    };
  }

  const parsed = parseTeamUpdatePayload(params.payload);
  if (!parsed.ok) {
    return {
      ok: false,
      error: validationServiceError(parsed.error),
    };
  }

  try {
    const schemaCheck = customFieldSchemaRenameError(
      existingTeam,
      parsed.data.itemCustomFieldSchema
    );
    if (!schemaCheck.ok) return schemaCheck;

    const { companyName, ...teamOnlyFields } = parsed.data;
    const logo = await uploadLabelLogoIfDataUrl({
      teamId: params.teamId,
      logoUrl: teamOnlyFields.labelLogoUrl,
      requestHost: params.requestHost,
    });
    if (!logo.ok) return logo;

    const applied = await applyTeamUpdatePayload({
      teamId: params.teamId,
      companyId: existingTeam.companyId,
      companyName,
      payloadWithLogo: teamPayloadWithLogo(teamOnlyFields, logo.data),
    });
    if (!applied.ok) return applied;

    const updatedWithStats = await getTeamWithStats(params.teamId);
    if (!updatedWithStats) {
      return {
        ok: false,
        error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
      };
    }

    return { ok: true, data: { team: toTeamDto(updatedWithStats) } };
  } catch (error: unknown) {
    return {
      ok: false,
      error: mapTeamUpdateError(error),
    };
  }
}

export interface DeleteTeamWithAuthorizationInput {
  teamId: number;
  requestUserId: number | null;
}

export async function deleteTeamWithAuthorization(
  params: DeleteTeamWithAuthorizationInput
): Promise<ServiceResult<null>> {
  const existingTeam = await getTeamWithStats(params.teamId);
  if (!existingTeam) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }
  if (
    existingTeam.stripeSubscriptionStatus &&
    BLOCKED_TEAM_DELETE_SUBSCRIPTION_STATUSES.has(existingTeam.stripeSubscriptionStatus)
  ) {
    return {
      ok: false,
      error: makeServiceError(
        409,
        ERROR_CODES.VALIDATION_ERROR,
        "Cannot delete team while subscription is active"
      ),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "team:delete",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    if (auth.status === 403) {
      return {
        ok: false,
        error: {
          status: 403,
          errorCode: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
          error: "Only team admins can delete a team",
        },
      };
    }
    return {
      ok: false,
      error: authServiceError(auth),
    };
  }

  try {
    const deleted = await deleteTeam(params.teamId);
    if (!deleted) {
      return {
        ok: false,
        error: internalServiceError("Failed to delete team"),
      };
    }

    return { ok: true, data: null };
  } catch {
    return {
      ok: false,
      error: internalServiceError("An error occurred while deleting the team"),
    };
  }
}
