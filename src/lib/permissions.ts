import type { NextRequest } from "next/server";
import { findUserById } from "@/lib/db/users";
import { getTeamWithStats } from "@/lib/db/teams";
import { getTeamMemberAccessRow } from "@/lib/db/team-members";
import { findCompanyRoleById } from "@/lib/db/company-roles";
import { getUserIdFromSessionCookie } from "@/lib/session";
import type { TeamMemberRole, UserRole } from "@/db/schema";
import {
  hasTeamPermission,
  parsePermissionOverridesJson,
  parseStoredWritePermissions,
  resolveEffectiveTeamAccess,
  type TeamPermission,
} from "@/lib/team-permissions";

export type { EffectiveTeamAccess, TeamPermission } from "@/lib/team-permissions";

export type Permission =
  | "team:create"
  | "team:update"
  | "team:delete"
  | "item:write"
  | "item:delete"
  | "location:write"
  | "location:delete"
  | "stock:in"
  | "stock:out"
  | "stock:move"
  | "stock:adjust"
  | "transaction:delete";

const permissionMatrix: Record<Permission, UserRole[]> = {
  "team:create": ["admin", "operator"],
  "team:update": ["admin"],
  "team:delete": ["admin"],
  "item:write": ["admin", "operator"],
  "item:delete": ["admin", "operator"],
  "location:write": ["admin", "operator"],
  "location:delete": ["admin", "operator"],
  "stock:in": ["admin", "operator"],
  "stock:out": ["admin", "operator"],
  "stock:move": ["admin", "operator"],
  "stock:adjust": ["admin", "operator"],
  "transaction:delete": ["admin", "operator"],
};

const USER_ROLES = ["admin", "operator", "viewer", "super_admin"] as const;
const TEAM_MEMBER_ROLES = ["admin", "operator", "viewer", "custom"] as const;

function isOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[]
): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

export function isUserRole(value: unknown): value is UserRole {
  return isOneOf(value, USER_ROLES);
}

export function isTeamMemberRole(value: unknown): value is TeamMemberRole {
  return isOneOf(value, TEAM_MEMBER_ROLES);
}

export function can(role: UserRole, permission: Permission) {
  if (role === "super_admin") {
    return true;
  }
  return permissionMatrix[permission].includes(role);
}

export function getUserIdFromRequest(request: NextRequest): number | null {
  return getUserIdFromSessionCookie(request);
}

async function loadCustomRoleInput(customRoleId: number | null) {
  if (customRoleId == null) return null;
  const role = await findCompanyRoleById(customRoleId);
  if (!role) return null;
  const permissions = parseStoredWritePermissions(role.permissionsJson);
  if (permissions === null) return null;
  return { id: role.id, permissions, qrOnly: role.qrOnly };
}

async function loadEffectiveTeamAccess(membership: {
  role: TeamMemberRole;
  customRoleId: number | null;
  permissionOverridesJson: string | null;
}) {
  const customRole = await loadCustomRoleInput(membership.customRoleId);
  const permissionOverrides = parsePermissionOverridesJson(
    membership.permissionOverridesJson
  );
  return resolveEffectiveTeamAccess({
    role: membership.role,
    customRole,
    permissionOverrides,
  });
}

async function loadTeamAndUser(params: {
  teamId: number;
  requestUserId?: number | null;
}) {
  if (!params.requestUserId) {
    return { ok: false as const, status: 401, error: "User not authenticated" as const };
  }

  const team = await getTeamWithStats(params.teamId);
  if (!team) {
    return { ok: false as const, status: 404, error: "Team not found" as const };
  }

  const user = await findUserById(params.requestUserId);
  if (!user) {
    return { ok: false as const, status: 401, error: "User not authenticated" as const };
  }

  return { ok: true as const, team, user };
}

async function getTeamAccessContext(params: {
  teamId: number;
  requestUserId?: number | null;
}) {
  const loaded = await loadTeamAndUser(params);
  if (!loaded.ok) return loaded;

  const membership = await getTeamMemberAccessRow(
    params.teamId,
    loaded.user.id
  );
  if (!membership) {
    return { ok: false as const, status: 403, error: "Forbidden" as const };
  }

  const access = await loadEffectiveTeamAccess(membership);
  return {
    ok: true as const,
    team: loaded.team,
    user: loaded.user,
    teamRole: membership.role,
    access,
  };
}

export async function authorizeTeamAccess(params: {
  teamId: number;
  requestUserId?: number | null;
}) {
  return getTeamAccessContext(params);
}

export async function authorizePermission(params: {
  permission: Permission;
  targetUserId: number;
  requestUserId?: number | null;
}) {
  if (!params.requestUserId) {
    return { ok: false, status: 401, error: "User not authenticated" as const };
  }

  const userId = params.requestUserId;

  if (userId !== params.targetUserId) {
    return { ok: false, status: 403, error: "Forbidden" as const };
  }

  const user = await findUserById(userId);
  if (!user) {
    return { ok: false, status: 401, error: "User not authenticated" as const };
  }

  if (!can(user.role, params.permission)) {
    return { ok: false, status: 403, error: "Insufficient permissions" as const };
  }

  return { ok: true as const, user };
}

export async function authorizeTeamPermission(params: {
  permission: TeamPermission;
  teamId: number;
  requestUserId?: number | null;
}) {
  const context = await getTeamAccessContext(params);
  if (!context.ok) return context;

  if (!hasTeamPermission(context.access, params.permission)) {
    return { ok: false, status: 403, error: "Insufficient permissions" as const };
  }

  return {
    ok: true as const,
    team: context.team,
    user: context.user,
    teamRole: context.teamRole,
    access: context.access,
  };
}
