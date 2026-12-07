import {
  createUser,
  findUserById,
  updateUserEmail,
  updateUserPassword,
} from "@/lib/db/users";
import {
  countActiveTeamAdmins,
  ensureActiveCompanyMember,
  findUserByEmail,
  getCompanyActiveUsers,
  getCompanyTeams,
  getCompanyTeamsByIds,
  getTeamMembers,
  getTeamMembersWithUsers,
  isActiveCompanyMember,
  suspendTeamMember,
  updateTeamMemberRole,
  upsertTeamMember,
} from "@/lib/db/team-members";
import { findCompanyRoleById } from "@/lib/db/company-roles";
import { ERROR_CODES } from "@/lib/errors";
import { verifyPassword } from "@/lib/auth";
import { authorizeTeamPermission, isTeamMemberRole } from "@/lib/permissions";
import { isValidEmail, normalizeEmail } from "@/lib/contracts/schemas";
import type {
  AvailableUserDto,
  CompanyTeamDto,
  ManagedUserDto,
  ServiceError,
  ServiceResult,
} from "@/lib/services/types";
import {
  authServiceError,
  internalServiceError,
  makeServiceError,
  notFoundServiceError,
  validationServiceError,
} from "@/lib/services/errors";
import {
  toAvailableUserDto,
  toCompanyTeamDto,
  toManagedUserDto,
} from "@/lib/services/mappers";
import { notifyNewUserRegistered } from "@/lib/services/new-user-alert";
import {
  parseTeamMemberRoleAssignment,
  type TeamMemberRoleAssignment,
} from "@/lib/team-member-assignment";
import type { TeamMemberRole } from "@/db/schema";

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

function parseRequiredAssignment(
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

function parseOptionalAssignment(
  body: Record<string, unknown>
): ServiceResult<TeamMemberRoleAssignment | null> {
  if (body.role === undefined) {
    return { ok: true, data: null };
  }
  return parseRequiredAssignment(body);
}

async function assertAssignableCustomRole(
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

async function persistCreatedAssignments(params: {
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

async function applyManagedMemberAssignment(params: {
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

export async function getTeamUsersForManagement(params: {
  teamId: number;
  requestUserId: number | null;
}): Promise<
  ServiceResult<{
    members: ManagedUserDto[];
    availableUsers: AvailableUserDto[];
    companyTeams: CompanyTeamDto[];
    currentUserId: number;
  }>
> {
  if (!params.requestUserId) {
    return {
      ok: false,
      error: makeServiceError(
        401,
        ERROR_CODES.USER_NOT_AUTHENTICATED,
        "User not authenticated"
      ),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "team:update",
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
      error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  try {
    const members = await getTeamMembersWithUsers(params.teamId);
    let availableUsers: AvailableUserDto[] = [];
    let companyTeams: CompanyTeamDto[] = [];

    if (team.companyId) {
      const companyUsers = await getCompanyActiveUsers(team.companyId);
      const memberIds = new Set(members.map((member) => member.userId));
      availableUsers = companyUsers
        .filter((user) => !memberIds.has(user.id))
        .map(toAvailableUserDto);
      companyTeams = (await getCompanyTeams(team.companyId)).map(toCompanyTeamDto);
    }

    return {
      ok: true,
      data: {
        members: members.map(toManagedUserDto),
        availableUsers,
        companyTeams,
        currentUserId: params.requestUserId,
      },
    };
  } catch {
    return {
      ok: false,
      error: internalServiceError("An error occurred while listing users"),
    };
  }
}

export async function createOrAttachTeamMember(params: {
  teamId: number;
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ teamIds: number[] }>> {
  if (!params.requestUserId) {
    return {
      ok: false,
      error: makeServiceError(
        401,
        ERROR_CODES.USER_NOT_AUTHENTICATED,
        "User not authenticated"
      ),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "team:update",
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
      error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  try {
    const body =
      params.payload && typeof params.payload === "object"
        ? (params.payload as Record<string, unknown>)
        : {};
    let userId = parseInt(String(body.userId), 10);
    const password = typeof body.password === "string" ? body.password : "";
    const rawEmail = typeof body.email === "string" ? body.email : "";
    const email = normalizeEmail(rawEmail);

    if (isNaN(userId)) {
      if (!email) {
        return {
          ok: false,
          error: validationServiceError("User ID or email is required"),
        };
      }
      if (!isValidEmail(email)) {
        return {
          ok: false,
          error: validationServiceError("Invalid email format"),
        };
      }

      const foundUser = await findUserByEmail(email);
      if (foundUser) {
        userId = foundUser.id;
      } else {
        if (!password || password.length < 6) {
          return {
            ok: false,
            error: makeServiceError(
              400,
              ERROR_CODES.PASSWORD_TOO_SHORT,
              "Password is required with at least 6 characters to create a new user"
            ),
          };
        }

        const createdUser = await createUser({
          email,
          password,
          role: "viewer",
        });
        userId = createdUser.id;
        await notifyNewUserRegistered({
          email: createdUser.email,
          source: "team_member",
        });
      }
    }

    const assignment = parseRequiredAssignment(body);
    if (!assignment.ok) return assignment;

    let targetTeamIds = [params.teamId];
    if (Array.isArray(body.teamIds)) {
      targetTeamIds = body.teamIds
        .map((value: unknown) => parseInt(String(value), 10))
        .filter((value: number) => !isNaN(value));
    }
    if (targetTeamIds.length === 0) {
      targetTeamIds = [params.teamId];
    }

    if (team.companyId) {
      await ensureActiveCompanyMember(team.companyId, userId);
      const isCompanyMember = await isActiveCompanyMember(team.companyId, userId);
      if (!isCompanyMember) {
        return {
          ok: false,
          error: makeServiceError(
            403,
            ERROR_CODES.FORBIDDEN,
            "User is not an active member of this company"
          ),
        };
      }

      const validTeams = await getCompanyTeamsByIds(team.companyId, targetTeamIds);
      if (validTeams.length !== targetTeamIds.length) {
        return {
          ok: false,
          error: validationServiceError(
            "One or more selected teams are invalid for this company"
          ),
        };
      }
    }

    const persisted = await persistCreatedAssignments({
      teamIds: targetTeamIds,
      userId,
      companyId: team.companyId,
      assignment: assignment.data,
    });
    if (!persisted.ok) return persisted;

    return { ok: true, data: { teamIds: targetTeamIds } };
  } catch {
    return {
      ok: false,
      error: internalServiceError("An error occurred while saving team member"),
    };
  }
}

export async function updateManagedTeamMember(params: {
  teamId: number;
  targetUserId: number;
  requestUserId: number | null;
  payload: unknown;
}): Promise<
  ServiceResult<{
    member: ManagedUserDto;
  }>
> {
  if (!params.requestUserId) {
    return {
      ok: false,
      error: makeServiceError(
        401,
        ERROR_CODES.USER_NOT_AUTHENTICATED,
        "User not authenticated"
      ),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "team:update",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  try {
    const body =
      params.payload && typeof params.payload === "object"
        ? (params.payload as Record<string, unknown>)
        : {};
    const rawEmail = typeof body.email === "string" ? body.email : "";
    const email = normalizeEmail(rawEmail);
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

    const assignment = parseOptionalAssignment(body);
    if (!assignment.ok) return assignment;
    const applied = await applyManagedMemberAssignment({
      teamId: params.teamId,
      userId: params.targetUserId,
      companyId: auth.team.companyId,
      assignment: assignment.data,
    });
    if (!applied.ok) return applied;

    if (email) {
      if (!isValidEmail(email)) {
        return {
          ok: false,
          error: validationServiceError("Invalid email format"),
        };
      }

      const existingUser = await findUserByEmail(email);
      if (existingUser && existingUser.id !== params.targetUserId) {
        return {
          ok: false,
          error: makeServiceError(
            400,
            ERROR_CODES.EMAIL_ALREADY_IN_USE,
            "Email already in use"
          ),
        };
      }

      const updatedUser = await updateUserEmail(params.targetUserId, email);
      if (!updatedUser) {
        return {
          ok: false,
          error: notFoundServiceError(ERROR_CODES.USER_NOT_FOUND, "User not found"),
        };
      }
    }

    if (newPassword) {
      if (newPassword.length < 6) {
        return {
          ok: false,
          error: makeServiceError(400, ERROR_CODES.PASSWORD_TOO_SHORT, "Password is too short"),
        };
      }

      await updateUserPassword(params.targetUserId, newPassword);
    }

    const refreshedMembers = await getTeamMembersWithUsers(params.teamId);
    const refreshedMember = refreshedMembers.find(
      (member) => member.userId === params.targetUserId
    );
    if (!refreshedMember) {
      return {
        ok: false,
        error: notFoundServiceError(ERROR_CODES.TEAM_MEMBER_NOT_FOUND, "Team member not found"),
      };
    }

    return {
      ok: true,
      data: {
        member: toManagedUserDto(refreshedMember),
      },
    };
  } catch {
    return {
      ok: false,
      error: makeServiceError(
        500,
        ERROR_CODES.TEAM_MEMBER_UPDATE_FAILED,
        "Team member update failed"
      ),
    };
  }
}

export async function removeManagedTeamMember(params: {
  teamId: number;
  targetUserId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<{ messageCode: "TEAM_MEMBER_REMOVED" }>> {
  if (!params.requestUserId) {
    return {
      ok: false,
      error: makeServiceError(
        401,
        ERROR_CODES.USER_NOT_AUTHENTICATED,
        "User not authenticated"
      ),
    };
  }

  const auth = await authorizeTeamPermission({
    permission: "team:update",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  try {
    const members = await getTeamMembers(params.teamId);
    const currentMember = members.find((member) => member.userId === params.targetUserId);
    if (!currentMember) {
      return {
        ok: false,
        error: notFoundServiceError(ERROR_CODES.TEAM_MEMBER_NOT_FOUND, "Team member not found"),
      };
    }

    if (currentMember.role === "admin") {
      const adminCount = await countActiveTeamAdmins(params.teamId);
      if (adminCount <= 1) {
        return {
          ok: false,
          error: makeServiceError(
            400,
            ERROR_CODES.LAST_ADMIN_CANNOT_BE_REMOVED,
            "Last admin cannot be removed"
          ),
        };
      }
    }

    const membership = await suspendTeamMember(params.teamId, params.targetUserId);
    if (!membership) {
      return {
        ok: false,
        error: notFoundServiceError(ERROR_CODES.TEAM_MEMBER_NOT_FOUND, "Team member not found"),
      };
    }

    return { ok: true, data: { messageCode: "TEAM_MEMBER_REMOVED" } };
  } catch {
    return {
      ok: false,
      error: makeServiceError(
        500,
        ERROR_CODES.TEAM_MEMBER_REMOVE_FAILED,
        "Team member remove failed"
      ),
    };
  }
}

export async function updateOwnPassword(params: {
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ messageCode: "PASSWORD_UPDATED" }>> {
  if (!params.requestUserId) {
    return {
      ok: false,
      error: makeServiceError(
        401,
        ERROR_CODES.USER_NOT_AUTHENTICATED,
        "User not authenticated"
      ),
    };
  }

  const body =
    params.payload && typeof params.payload === "object"
      ? (params.payload as Record<string, unknown>)
      : {};

  const currentPassword =
    typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const passwordConfirmation =
    typeof body.passwordConfirmation === "string" ? body.passwordConfirmation : "";

  if (!currentPassword || !newPassword || !passwordConfirmation) {
    return {
      ok: false,
      error: makeServiceError(
        400,
        ERROR_CODES.PASSWORD_FIELDS_REQUIRED,
        "Current password, new password, and password confirmation are required"
      ),
    };
  }

  if (newPassword.length < 6) {
    return {
      ok: false,
      error: makeServiceError(
        400,
        ERROR_CODES.PASSWORD_TOO_SHORT,
        "Password must be at least 6 characters"
      ),
    };
  }

  if (newPassword !== passwordConfirmation) {
    return {
      ok: false,
      error: makeServiceError(
        400,
        ERROR_CODES.PASSWORD_CONFIRMATION_MISMATCH,
        "Password confirmation does not match"
      ),
    };
  }

  if (currentPassword === newPassword) {
    return {
      ok: false,
      error: makeServiceError(
        400,
        ERROR_CODES.PASSWORD_MUST_DIFFER,
        "New password must be different from current password"
      ),
    };
  }

  try {
    const user = await findUserById(params.requestUserId);
    if (!user) {
      return {
        ok: false,
        error: makeServiceError(404, ERROR_CODES.USER_NOT_FOUND, "User not found"),
      };
    }

    const validCurrentPassword = await verifyPassword(currentPassword, user.passwordHash);
    if (!validCurrentPassword) {
      return {
        ok: false,
        error: makeServiceError(
          400,
          ERROR_CODES.CURRENT_PASSWORD_INCORRECT,
          "Current password is incorrect"
        ),
      };
    }

    await updateUserPassword(params.requestUserId, newPassword);
    return { ok: true, data: { messageCode: "PASSWORD_UPDATED" } };
  } catch {
    return {
      ok: false,
      error: makeServiceError(500, ERROR_CODES.INTERNAL_ERROR, "Password update failed"),
    };
  }
}
