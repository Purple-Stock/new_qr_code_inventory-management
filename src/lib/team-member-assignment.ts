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

function parseCustomRoleId(value: unknown): {
  present: boolean;
  id: number | null;
} {
  if (value === undefined || value === null || value === "") {
    return { present: false, id: null };
  }
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return { present: true, id: value };
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed > 0) {
      return { present: true, id: parsed };
    }
  }
  return { present: true, id: null };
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
