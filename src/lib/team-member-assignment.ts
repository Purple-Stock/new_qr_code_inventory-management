import type { TeamMemberRole } from "@/db/schema";
import {
  sanitizePermissionOverrides,
  serializePermissionOverrides,
} from "@/lib/team-permissions";

export type TeamMemberRoleAssignment =
  | {
      role: "custom";
      customRoleId: number;
      permissionOverridesJson: null;
    }
  | {
      role: Exclude<TeamMemberRole, "custom">;
      customRoleId: null;
      permissionOverridesJson: string | null;
    };

type ParseAssignmentResult =
  | { ok: true; data: TeamMemberRoleAssignment }
  | { ok: false; error: string };

function isAbsentRoleId(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

function asPositiveInt(value: number): number | null {
  if (!Number.isInteger(value) || value <= 0) {
    return null;
  }
  return value;
}

function parseCustomRoleId(value: unknown): {
  present: boolean;
  id: number | null;
} {
  if (isAbsentRoleId(value)) {
    return { present: false, id: null };
  }
  if (typeof value === "number") {
    return { present: true, id: asPositiveInt(value) };
  }
  if (typeof value !== "string" || value.trim() === "") {
    return { present: true, id: null };
  }
  return { present: true, id: asPositiveInt(Number(value)) };
}

function customAssignment(customRoleId: number): TeamMemberRoleAssignment {
  return {
    role: "custom",
    customRoleId,
    permissionOverridesJson: null,
  };
}

function factoryAssignment(
  role: Exclude<TeamMemberRole, "custom">,
  permissionOverrides: unknown
): TeamMemberRoleAssignment {
  const overrides =
    role === "operator" ? sanitizePermissionOverrides(permissionOverrides) : null;
  return {
    role,
    customRoleId: null,
    permissionOverridesJson: serializePermissionOverrides(overrides),
  };
}

export function parseTeamMemberRoleAssignment(params: {
  role: TeamMemberRole;
  customRoleId: unknown;
  permissionOverrides: unknown;
}): ParseAssignmentResult {
  const customRole = parseCustomRoleId(params.customRoleId);
  if (params.role === "custom") {
    if (customRole.id == null) {
      return { ok: false, error: "Custom role is required" };
    }
    return { ok: true, data: customAssignment(customRole.id) };
  }
  if (customRole.present) {
    return { ok: false, error: "Custom role is not allowed for this role" };
  }
  return {
    ok: true,
    data: factoryAssignment(params.role, params.permissionOverrides),
  };
}
