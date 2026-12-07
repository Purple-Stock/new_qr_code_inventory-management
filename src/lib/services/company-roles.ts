import {
  detachInactiveCompanyRoleAssignments,
  countMembersUsingCompanyRole,
  deleteCompanyRole,
  findCompanyRoleById,
  insertCompanyRole,
  listCompanyRoles,
  updateCompanyRole,
} from "@/lib/db/company-roles";
import type { CompanyRole } from "@/db/schema";
import { ERROR_CODES } from "@/lib/errors";
import { isUniqueConstraintError } from "@/lib/error-utils";
import { authorizeTeamPermission } from "@/lib/permissions";
import {
  TEAM_WRITE_PERMISSIONS,
  validateCustomRolePayload,
  type TeamWritePermission,
} from "@/lib/team-permissions";
import type {
  CompanyRoleDto,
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

type CompanyRoleWrite = {
  name: string;
  permissions: TeamWritePermission[];
  qrOnly: boolean;
};

type CompanyRoleAdminScope =
  | { ok: true; companyId: number }
  | { ok: false; error: ServiceError };

function companyRequiredError(): ServiceError {
  return makeServiceError(
    400,
    ERROR_CODES.COMPANY_REQUIRED,
    "Team has no company"
  );
}

function companyRoleInUseError(): ServiceError {
  return makeServiceError(
    409,
    ERROR_CODES.COMPANY_ROLE_IN_USE,
    "Company role is in use"
  );
}

function isTeamWritePermission(value: string): value is TeamWritePermission {
  return (TEAM_WRITE_PERMISSIONS as readonly string[]).includes(value);
}

function parseStoredPermissions(json: string): TeamWritePermission[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is TeamWritePermission =>
        typeof entry === "string" && isTeamWritePermission(entry)
    );
  } catch {
    return [];
  }
}

function toCompanyRoleDto(role: CompanyRole): CompanyRoleDto {
  return {
    id: role.id,
    companyId: role.companyId,
    name: role.name,
    permissions: parseStoredPermissions(role.permissionsJson),
    qrOnly: role.qrOnly,
  };
}

function parseCompanyRolePayload(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false as const, error: "Invalid request data" };
  }
  const body = payload as Record<string, unknown>;
  return validateCustomRolePayload({
    name: body.name,
    permissions: body.permissions,
    qrOnly: body.qrOnly,
  });
}

function roleWriteValues(data: CompanyRoleWrite) {
  return {
    name: data.name,
    permissionsJson: JSON.stringify(data.permissions),
    qrOnly: data.qrOnly,
  };
}

function mapWriteError(
  error: unknown,
  action: "creating" | "updating"
): ServiceError {
  if (isUniqueConstraintError(error)) {
    return makeServiceError(
      409,
      ERROR_CODES.COMPANY_ROLE_NAME_TAKEN,
      "Company role name already taken"
    );
  }
  return internalServiceError(
    `An error occurred while ${action} the company role`
  );
}

async function authorizeCompanyRoleAdmin(params: {
  teamId: number;
  requestUserId: number | null;
}): Promise<CompanyRoleAdminScope> {
  const auth = await authorizeTeamPermission({
    permission: "team:update",
    teamId: params.teamId,
    requestUserId: params.requestUserId,
  });
  if (!auth.ok) {
    return { ok: false, error: authServiceError(auth) };
  }
  if (auth.team.companyId == null) {
    return { ok: false, error: companyRequiredError() };
  }
  return { ok: true, companyId: auth.team.companyId };
}

async function loadRoleInCompany(
  roleId: number,
  companyId: number
): Promise<ServiceResult<CompanyRole>> {
  const role = await findCompanyRoleById(roleId);
  if (!role || role.companyId !== companyId) {
    return {
      ok: false,
      error: notFoundServiceError(
        ERROR_CODES.COMPANY_ROLE_NOT_FOUND,
        "Company role not found"
      ),
    };
  }
  return { ok: true, data: role };
}

async function persistCreatedRole(
  companyId: number,
  data: CompanyRoleWrite
): Promise<ServiceResult<{ role: CompanyRoleDto }>> {
  try {
    const role = await insertCompanyRole({
      companyId,
      ...roleWriteValues(data),
    });
    return { ok: true, data: { role: toCompanyRoleDto(role) } };
  } catch (error: unknown) {
    return { ok: false, error: mapWriteError(error, "creating") };
  }
}

async function persistUpdatedRole(
  roleId: number,
  data: CompanyRoleWrite
): Promise<ServiceResult<{ role: CompanyRoleDto }>> {
  try {
    const role = await updateCompanyRole(roleId, roleWriteValues(data));
    if (!role) {
      return {
        ok: false,
        error: notFoundServiceError(
          ERROR_CODES.COMPANY_ROLE_NOT_FOUND,
          "Company role not found"
        ),
      };
    }
    return { ok: true, data: { role: toCompanyRoleDto(role) } };
  } catch (error: unknown) {
    return { ok: false, error: mapWriteError(error, "updating") };
  }
}

async function persistDeletedRole(
  roleId: number
): Promise<ServiceResult<null>> {
  try {
    await detachInactiveCompanyRoleAssignments(roleId);
    await deleteCompanyRole(roleId);
    return { ok: true, data: null };
  } catch {
    return {
      ok: false,
      error: internalServiceError(
        "An error occurred while deleting the company role"
      ),
    };
  }
}

export async function listCompanyRolesForTeam(params: {
  teamId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<{ roles: CompanyRoleDto[] }>> {
  const scoped = await authorizeCompanyRoleAdmin(params);
  if (!scoped.ok) return scoped;
  try {
    const roles = await listCompanyRoles(scoped.companyId);
    return { ok: true, data: { roles: roles.map(toCompanyRoleDto) } };
  } catch {
    return {
      ok: false,
      error: internalServiceError(
        "An error occurred while fetching company roles"
      ),
    };
  }
}

export async function createCompanyRoleForTeam(params: {
  teamId: number;
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ role: CompanyRoleDto }>> {
  const scoped = await authorizeCompanyRoleAdmin(params);
  if (!scoped.ok) return scoped;
  const parsed = parseCompanyRolePayload(params.payload);
  if (!parsed.ok) {
    return { ok: false, error: validationServiceError(parsed.error) };
  }
  return persistCreatedRole(scoped.companyId, parsed.data);
}

export async function updateCompanyRoleForTeam(params: {
  teamId: number;
  roleId: number;
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<{ role: CompanyRoleDto }>> {
  const scoped = await authorizeCompanyRoleAdmin(params);
  if (!scoped.ok) return scoped;
  const existing = await loadRoleInCompany(params.roleId, scoped.companyId);
  if (!existing.ok) return existing;
  const parsed = parseCompanyRolePayload(params.payload);
  if (!parsed.ok) {
    return { ok: false, error: validationServiceError(parsed.error) };
  }
  return persistUpdatedRole(existing.data.id, parsed.data);
}

export async function deleteCompanyRoleForTeam(params: {
  teamId: number;
  roleId: number;
  requestUserId: number | null;
}): Promise<ServiceResult<null>> {
  const scoped = await authorizeCompanyRoleAdmin(params);
  if (!scoped.ok) return scoped;
  const existing = await loadRoleInCompany(params.roleId, scoped.companyId);
  if (!existing.ok) return existing;
  const inUse = await countMembersUsingCompanyRole(existing.data.id);
  if (inUse > 0) {
    return { ok: false, error: companyRoleInUseError() };
  }
  return persistDeletedRole(existing.data.id);
}
