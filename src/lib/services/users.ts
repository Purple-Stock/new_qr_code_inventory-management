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
} from "@/lib/db/team-members";
import { ERROR_CODES } from "@/lib/errors";
import { verifyPassword } from "@/lib/auth";
import { authorizeTeamPermission } from "@/lib/permissions";
import { isValidEmail, normalizeEmail } from "@/lib/contracts/schemas";
import type {
  AvailableUserDto,
  CompanyTeamDto,
  ManagedUserDto,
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
  applyManagedMemberAssignment,
  assertAssignableCustomRole,
  parseOptionalAssignment,
  parseRequiredAssignment,
  persistCreatedAssignments,
} from "@/lib/services/users/assignment";

function unauthenticatedResult<T>(): ServiceResult<T> {
  return {
    ok: false,
    error: makeServiceError(
      401,
      ERROR_CODES.USER_NOT_AUTHENTICATED,
      "User not authenticated"
    ),
  };
}

function requireRequestUserId(
  requestUserId: number | null
): ServiceResult<number> {
  if (!requestUserId) {
    return unauthenticatedResult();
  }
  return { ok: true, data: requestUserId };
}

async function requireTeamUpdateAccess(params: {
  teamId: number;
  requestUserId: number;
}): Promise<ServiceResult<{ companyId: number | null }>> {
  const auth = await authorizeTeamPermission({
    permission: "team:update",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }
  if (!auth.team) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }
  return { ok: true, data: auth.team };
}

function payloadRecord(payload: unknown): Record<string, unknown> {
  if (payload && typeof payload === "object") {
    return payload as Record<string, unknown>;
  }
  return {};
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function createUserFromEmail(
  email: string,
  password: string
): Promise<ServiceResult<number>> {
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
  await notifyNewUserRegistered({
    email: createdUser.email,
    source: "team_member",
  });
  return { ok: true, data: createdUser.id };
}

async function resolveUserByEmail(
  rawEmail: string,
  password: string
): Promise<ServiceResult<number>> {
  const email = normalizeEmail(rawEmail);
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
    return { ok: true, data: foundUser.id };
  }
  return createUserFromEmail(email, password);
}

async function resolveExistingOrCreateUser(
  body: Record<string, unknown>
): Promise<ServiceResult<number>> {
  const parsedUserId = parseInt(String(body.userId), 10);
  if (!isNaN(parsedUserId)) {
    return { ok: true, data: parsedUserId };
  }
  return resolveUserByEmail(stringField(body.email), stringField(body.password));
}

function resolveTargetTeamIds(
  body: Record<string, unknown>,
  fallbackTeamId: number
): number[] {
  if (!Array.isArray(body.teamIds)) {
    return [fallbackTeamId];
  }
  const parsed = body.teamIds
    .map((value: unknown) => parseInt(String(value), 10))
    .filter((value: number) => !isNaN(value));
  if (parsed.length === 0) {
    return [fallbackTeamId];
  }
  return parsed;
}

async function assertCompanyMembershipForAssign(params: {
  companyId: number | null;
  userId: number;
  targetTeamIds: number[];
}): Promise<ServiceResult<null>> {
  if (!params.companyId) {
    return { ok: true, data: null };
  }

  await ensureActiveCompanyMember(params.companyId, params.userId);
  const isCompanyMember = await isActiveCompanyMember(
    params.companyId,
    params.userId
  );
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

  const validTeams = await getCompanyTeamsByIds(
    params.companyId,
    params.targetTeamIds
  );
  if (validTeams.length !== params.targetTeamIds.length) {
    return {
      ok: false,
      error: validationServiceError(
        "One or more selected teams are invalid for this company"
      ),
    };
  }
  return { ok: true, data: null };
}

async function persistNewTeamMember(params: {
  teamId: number;
  companyId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ teamIds: number[] }>> {
  try {
    const body = payloadRecord(params.payload);
    const assignment = parseRequiredAssignment(body);
    if (!assignment.ok) return assignment;
    const scoped = await assertAssignableCustomRole(
      params.companyId,
      assignment.data
    );
    if (!scoped.ok) return scoped;

    const user = await resolveExistingOrCreateUser(body);
    if (!user.ok) return user;

    const targetTeamIds = resolveTargetTeamIds(body, params.teamId);
    const membership = await assertCompanyMembershipForAssign({
      companyId: params.companyId,
      userId: user.data,
      targetTeamIds,
    });
    if (!membership.ok) return membership;

    const persisted = await persistCreatedAssignments({
      teamIds: targetTeamIds,
      userId: user.data,
      companyId: params.companyId,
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

async function applyManagedMemberEmail(
  targetUserId: number,
  email: string
): Promise<ServiceResult<null>> {
  if (!email) {
    return { ok: true, data: null };
  }
  if (!isValidEmail(email)) {
    return {
      ok: false,
      error: validationServiceError("Invalid email format"),
    };
  }

  const existingUser = await findUserByEmail(email);
  if (existingUser && existingUser.id !== targetUserId) {
    return {
      ok: false,
      error: makeServiceError(
        400,
        ERROR_CODES.EMAIL_ALREADY_IN_USE,
        "Email already in use"
      ),
    };
  }

  const updatedUser = await updateUserEmail(targetUserId, email);
  if (!updatedUser) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.USER_NOT_FOUND, "User not found"),
    };
  }
  return { ok: true, data: null };
}

async function applyManagedMemberPassword(
  targetUserId: number,
  newPassword: string
): Promise<ServiceResult<null>> {
  if (!newPassword) {
    return { ok: true, data: null };
  }
  if (newPassword.length < 6) {
    return {
      ok: false,
      error: makeServiceError(
        400,
        ERROR_CODES.PASSWORD_TOO_SHORT,
        "Password is too short"
      ),
    };
  }
  await updateUserPassword(targetUserId, newPassword);
  return { ok: true, data: null };
}

function parseManagedMemberPayload(payload: unknown): {
  body: Record<string, unknown>;
  email: string;
  newPassword: string;
} {
  const body = payloadRecord(payload);
  return {
    body,
    email: normalizeEmail(stringField(body.email)),
    newPassword: stringField(body.newPassword),
  };
}

async function loadManagedMember(
  teamId: number,
  targetUserId: number
): Promise<ServiceResult<ManagedUserDto>> {
  const refreshedMembers = await getTeamMembersWithUsers(teamId);
  const refreshedMember = refreshedMembers.find(
    (member) => member.userId === targetUserId
  );
  if (!refreshedMember) {
    return {
      ok: false,
      error: notFoundServiceError(
        ERROR_CODES.TEAM_MEMBER_NOT_FOUND,
        "Team member not found"
      ),
    };
  }
  return { ok: true, data: toManagedUserDto(refreshedMember) };
}

async function applyManagedMemberUpdates(params: {
  teamId: number;
  targetUserId: number;
  companyId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ member: ManagedUserDto }>> {
  try {
    const parsed = parseManagedMemberPayload(params.payload);
    const assignment = parseOptionalAssignment(parsed.body);
    if (!assignment.ok) return assignment;
    const applied = await applyManagedMemberAssignment({
      teamId: params.teamId,
      userId: params.targetUserId,
      companyId: params.companyId,
      assignment: assignment.data,
    });
    if (!applied.ok) return applied;

    const emailResult = await applyManagedMemberEmail(
      params.targetUserId,
      parsed.email
    );
    if (!emailResult.ok) return emailResult;

    const passwordResult = await applyManagedMemberPassword(
      params.targetUserId,
      parsed.newPassword
    );
    if (!passwordResult.ok) return passwordResult;

    const member = await loadManagedMember(params.teamId, params.targetUserId);
    if (!member.ok) return member;
    return { ok: true, data: { member: member.data } };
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

function parseOwnPasswordPayload(
  payload: unknown
): ServiceResult<{ currentPassword: string; newPassword: string }> {
  const body = payloadRecord(payload);
  const currentPassword = stringField(body.currentPassword);
  const newPassword = stringField(body.newPassword);
  const passwordConfirmation = stringField(body.passwordConfirmation);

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
  return { ok: true, data: { currentPassword, newPassword } };
}

async function verifyCurrentPassword(
  userId: number,
  currentPassword: string
): Promise<ServiceResult<null>> {
  const user = await findUserById(userId);
  if (!user) {
    return {
      ok: false,
      error: makeServiceError(404, ERROR_CODES.USER_NOT_FOUND, "User not found"),
    };
  }

  const validCurrentPassword = await verifyPassword(
    currentPassword,
    user.passwordHash
  );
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
  return { ok: true, data: null };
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
  const requester = requireRequestUserId(params.requestUserId);
  if (!requester.ok) return requester;

  const team = await requireTeamUpdateAccess({
    teamId: params.teamId,
    requestUserId: requester.data,
  });
  if (!team.ok) return team;

  try {
    const members = await getTeamMembersWithUsers(params.teamId);
    let availableUsers: AvailableUserDto[] = [];
    let companyTeams: CompanyTeamDto[] = [];

    if (team.data.companyId) {
      const companyUsers = await getCompanyActiveUsers(team.data.companyId);
      const memberIds = new Set(members.map((member) => member.userId));
      availableUsers = companyUsers
        .filter((user) => !memberIds.has(user.id))
        .map(toAvailableUserDto);
      companyTeams = (await getCompanyTeams(team.data.companyId)).map(
        toCompanyTeamDto
      );
    }

    return {
      ok: true,
      data: {
        members: members.map(toManagedUserDto),
        availableUsers,
        companyTeams,
        currentUserId: requester.data,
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
  const requester = requireRequestUserId(params.requestUserId);
  if (!requester.ok) return requester;

  const team = await requireTeamUpdateAccess({
    teamId: params.teamId,
    requestUserId: requester.data,
  });
  if (!team.ok) return team;

  return persistNewTeamMember({
    teamId: params.teamId,
    companyId: team.data.companyId,
    payload: params.payload,
  });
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
  const requester = requireRequestUserId(params.requestUserId);
  if (!requester.ok) return requester;

  const team = await requireTeamUpdateAccess({
    teamId: params.teamId,
    requestUserId: requester.data,
  });
  if (!team.ok) return team;

  return applyManagedMemberUpdates({
    teamId: params.teamId,
    targetUserId: params.targetUserId,
    companyId: team.data.companyId,
    payload: params.payload,
  });
}

export async function removeManagedTeamMember(params: {
  teamId: number;
  targetUserId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<{ messageCode: "TEAM_MEMBER_REMOVED" }>> {
  const requester = requireRequestUserId(params.requestUserId);
  if (!requester.ok) return requester;

  const auth = await authorizeTeamPermission({
    permission: "team:update",
    teamId: params.teamId,
    requestUserId: requester.data,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }

  try {
    const members = await getTeamMembers(params.teamId);
    const currentMember = members.find(
      (member) => member.userId === params.targetUserId
    );
    if (!currentMember) {
      return {
        ok: false,
        error: notFoundServiceError(
          ERROR_CODES.TEAM_MEMBER_NOT_FOUND,
          "Team member not found"
        ),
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

    const membership = await suspendTeamMember(
      params.teamId,
      params.targetUserId
    );
    if (!membership) {
      return {
        ok: false,
        error: notFoundServiceError(
          ERROR_CODES.TEAM_MEMBER_NOT_FOUND,
          "Team member not found"
        ),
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
  const requester = requireRequestUserId(params.requestUserId);
  if (!requester.ok) return requester;

  const parsed = parseOwnPasswordPayload(params.payload);
  if (!parsed.ok) return parsed;

  try {
    const verified = await verifyCurrentPassword(
      requester.data,
      parsed.data.currentPassword
    );
    if (!verified.ok) return verified;

    await updateUserPassword(requester.data, parsed.data.newPassword);
    return { ok: true, data: { messageCode: "PASSWORD_UPDATED" } };
  } catch {
    return {
      ok: false,
      error: makeServiceError(
        500,
        ERROR_CODES.INTERNAL_ERROR,
        "Password update failed"
      ),
    };
  }
}
