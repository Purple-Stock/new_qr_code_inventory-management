import type { TeamMemberRole } from "@/db/schema";
import { findCompanyRoleById } from "@/lib/db/company-roles";
import {
  countActiveTeamAdmins,
  getTeamMembers,
  updateTeamMemberRole,
  upsertTeamMember,
} from "@/lib/db/team-members";
import { ERROR_CODES } from "@/lib/errors";
import { isTeamMemberRole } from "@/lib/permissions";
import {
  makeServiceError,
  notFoundServiceError,
  validationServiceError,
} from "@/lib/services/errors";
import type { ServiceError, ServiceResult } from "@/lib/services/types";
import {
  parseTeamMemberRoleAssignment,
  type TeamMemberRoleAssignment,
} from "@/lib/team-member-assignment";

export type { TeamMemberRoleAssignment };

function teamMemberNotFoundError(): ServiceError {
  return notFoundServiceError(
    ERROR_CODES.TEAM_MEMBER_NOT_FOUND,
    "Team member not found"
  );
}

function companyRequiredError(): ServiceError {
  return makeServiceError(
    400,
    ERROR_CODES.COMPANY_REQUIRED,
    "Team has no company"
  );
}

export function parseRequiredAssignment(
  body: Record<string, unknown>
): ServiceResult<TeamMemberRoleAssignment> {
  if (!isTeamMemberRole(body.role)) {
    return { ok: false, error: validationServiceError("Invalid role") };
  }
  const parsed = parseTeamMemberRoleAssignment({
    role: body.role,
    customRoleId: body.customRoleId,
    permissionOverrides: body.permissionOverrides,
  });
  if (!parsed.ok) {
    return { ok: false, error: validationServiceError(parsed.error) };
  }
  return { ok: true, data: parsed.data };
}

export function parseOptionalAssignment(
  body: Record<string, unknown>
): ServiceResult<TeamMemberRoleAssignment | null> {
  if (body.role === undefined) {
    return { ok: true, data: null };
  }
  return parseRequiredAssignment(body);
}

export async function assertAssignableCustomRole(
  companyId: number | null,
  assignment: TeamMemberRoleAssignment
): Promise<ServiceResult<null>> {
  if (assignment.role !== "custom") {
    return { ok: true, data: null };
  }
  if (companyId == null) {
    return { ok: false, error: companyRequiredError() };
  }
  const role = await findCompanyRoleById(assignment.customRoleId);
  if (!role || role.companyId !== companyId) {
    return { ok: false, error: validationServiceError("Invalid custom role") };
  }
  return { ok: true, data: null };
}

async function demotionErrorIfSoleAdmin(
  teamId: number,
  currentRole: TeamMemberRole
): Promise<ServiceError | null> {
  if (currentRole !== "admin") return null;
  const adminCount = await countActiveTeamAdmins(teamId);
  if (adminCount > 1) return null;
  return makeServiceError(
    400,
    ERROR_CODES.LAST_ADMIN_CANNOT_BE_REMOVED,
    "Last admin cannot be removed"
  );
}

async function lastAdminDemotionError(params: {
  teamId: number;
  userId: number;
  nextRole: TeamMemberRole;
  requireExisting: boolean;
}): Promise<ServiceError | null> {
  if (params.nextRole === "admin") return null;
  const current = (await getTeamMembers(params.teamId)).find(
    (member) => member.userId === params.userId
  );
  if (!current) {
    return params.requireExisting ? teamMemberNotFoundError() : null;
  }
  return demotionErrorIfSoleAdmin(params.teamId, current.role);
}

async function upsertAssignmentOnTeam(params: {
  teamId: number;
  userId: number;
  assignment: TeamMemberRoleAssignment;
}): Promise<ServiceResult<null>> {
  const demotion = await lastAdminDemotionError({
    teamId: params.teamId,
    userId: params.userId,
    nextRole: params.assignment.role,
    requireExisting: false,
  });
  if (demotion) return { ok: false, error: demotion };
  await upsertTeamMember({
    teamId: params.teamId,
    userId: params.userId,
    ...params.assignment,
  });
  return { ok: true, data: null };
}

export async function persistCreatedAssignments(params: {
  teamIds: number[];
  userId: number;
  companyId: number | null;
  assignment: TeamMemberRoleAssignment;
}): Promise<ServiceResult<null>> {
  const scoped = await assertAssignableCustomRole(
    params.companyId,
    params.assignment
  );
  if (!scoped.ok) return scoped;
  for (const teamId of params.teamIds) {
    const saved = await upsertAssignmentOnTeam({
      teamId,
      userId: params.userId,
      assignment: params.assignment,
    });
    if (!saved.ok) return saved;
  }
  return { ok: true, data: null };
}

async function requireExistingMember(
  teamId: number,
  userId: number
): Promise<ServiceResult<null>> {
  const members = await getTeamMembers(teamId);
  const current = members.find((member) => member.userId === userId);
  if (!current) {
    return { ok: false, error: teamMemberNotFoundError() };
  }
  return { ok: true, data: null };
}

async function persistUpdatedAssignment(params: {
  teamId: number;
  userId: number;
  assignment: TeamMemberRoleAssignment;
}): Promise<ServiceResult<null>> {
  const demotion = await lastAdminDemotionError({
    teamId: params.teamId,
    userId: params.userId,
    nextRole: params.assignment.role,
    requireExisting: true,
  });
  if (demotion) return { ok: false, error: demotion };
  const membership = await updateTeamMemberRole({
    teamId: params.teamId,
    userId: params.userId,
    ...params.assignment,
  });
  if (!membership) {
    return { ok: false, error: teamMemberNotFoundError() };
  }
  return { ok: true, data: null };
}

export async function applyManagedMemberAssignment(params: {
  teamId: number;
  userId: number;
  companyId: number | null;
  assignment: TeamMemberRoleAssignment | null;
}): Promise<ServiceResult<null>> {
  if (!params.assignment) {
    return requireExistingMember(params.teamId, params.userId);
  }
  const scoped = await assertAssignableCustomRole(
    params.companyId,
    params.assignment
  );
  if (!scoped.ok) return scoped;
  return persistUpdatedAssignment({
    teamId: params.teamId,
    userId: params.userId,
    assignment: params.assignment,
  });
}
