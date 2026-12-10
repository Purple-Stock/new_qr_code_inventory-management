import type { StockTransactionType, TeamMemberRole } from "@/db/schema";

export const TEAM_WRITE_PERMISSIONS = [
  "item:write",
  "item:delete",
  "location:write",
  "location:delete",
  "stock:in",
  "stock:out",
  "stock:move",
  "stock:adjust",
  "transaction:delete",
] as const;

export type TeamWritePermission = (typeof TEAM_WRITE_PERMISSIONS)[number];

export type TeamPermission =
  | "team:update"
  | "team:delete"
  | TeamWritePermission;

export type PermissionOverrides = Partial<
  Record<TeamWritePermission | "qr_only", boolean>
>;

export type EffectiveTeamAccess = {
  role: TeamMemberRole;
  customRoleId: number | null;
  qrOnly: boolean;
  permissions: readonly TeamPermission[];
};

type CustomRoleInput = {
  id: number;
  permissions: TeamWritePermission[];
  qrOnly: boolean;
} | null;

export const OPERATOR_TEAM_PERMISSIONS: readonly TeamWritePermission[] =
  TEAM_WRITE_PERMISSIONS;

export const ADMIN_TEAM_PERMISSIONS: readonly TeamPermission[] = [
  "team:update",
  "team:delete",
  ...TEAM_WRITE_PERMISSIONS,
];

export const QR_ONLY_STOCK_OUT_PRESET = {
  permissions: ["stock:out"] as TeamWritePermission[],
  qrOnly: true,
};

const STOCK_PERMISSION_BY_TYPE: Record<
  Exclude<StockTransactionType, "count">,
  TeamWritePermission
> = {
  stock_in: "stock:in",
  stock_out: "stock:out",
  move: "stock:move",
  adjust: "stock:adjust",
};

export function stockPermissionForTransactionType(
  transactionType: StockTransactionType
): TeamWritePermission | null {
  if (transactionType === "count") return null;
  return STOCK_PERMISSION_BY_TYPE[transactionType];
}

export function hasTeamPermission(
  access: EffectiveTeamAccess,
  permission: TeamPermission
): boolean {
  return access.permissions.includes(permission);
}

export function isTeamWritePermission(
  value: string
): value is TeamWritePermission {
  return (TEAM_WRITE_PERMISSIONS as readonly string[]).includes(value);
}

export function parseStoredWritePermissions(
  json: string
): TeamWritePermission[] | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (entry): entry is TeamWritePermission =>
        typeof entry === "string" && isTeamWritePermission(entry)
    );
  } catch {
    return null;
  }
}

function isPermissionOverrideRecord(
  value: unknown
): value is Record<string, unknown> {
  if (!value || typeof value !== "object") {
    return false;
  }
  return !Array.isArray(value);
}

function applyQrOnlyOverride(result: PermissionOverrides, entry: boolean): void {
  if (entry) {
    result.qr_only = true;
  }
}

function applyWriteOverride(
  result: PermissionOverrides,
  key: string,
  entry: boolean
): void {
  if (!isTeamWritePermission(key) || entry) {
    return;
  }
  result[key] = false;
}

function applyOverrideEntry(
  result: PermissionOverrides,
  key: string,
  entry: unknown
): void {
  if (entry !== true && entry !== false) {
    return;
  }
  if (key === "qr_only") {
    applyQrOnlyOverride(result, entry);
    return;
  }
  applyWriteOverride(result, key, entry);
}

export function sanitizePermissionOverrides(
  value: unknown
): PermissionOverrides | null {
  if (!isPermissionOverrideRecord(value)) {
    return null;
  }
  const result: PermissionOverrides = {};
  for (const [key, entry] of Object.entries(value)) {
    applyOverrideEntry(result, key, entry);
  }
  if (Object.keys(result).length === 0) {
    return null;
  }
  return result;
}

export function parsePermissionOverridesJson(
  json: string | null | undefined
): PermissionOverrides | null {
  if (!json) return null;
  try {
    return sanitizePermissionOverrides(JSON.parse(json) as unknown);
  } catch {
    return null;
  }
}

export function serializePermissionOverrides(
  overrides: PermissionOverrides | null
): string | null {
  if (!overrides || Object.keys(overrides).length === 0) return null;
  return JSON.stringify(overrides);
}

function emptyAccess(role: TeamMemberRole): EffectiveTeamAccess {
  return {
    role,
    customRoleId: null,
    qrOnly: false,
    permissions: [],
  };
}

function adminAccess(): EffectiveTeamAccess {
  return {
    role: "admin",
    customRoleId: null,
    qrOnly: false,
    permissions: ADMIN_TEAM_PERMISSIONS,
  };
}

function viewerAccess(): EffectiveTeamAccess {
  return emptyAccess("viewer");
}

function customAccess(customRole: CustomRoleInput): EffectiveTeamAccess {
  if (!customRole) {
    return emptyAccess("custom");
  }
  return {
    role: "custom",
    customRoleId: customRole.id,
    qrOnly: customRole.qrOnly,
    permissions: customRole.permissions.filter(isTeamWritePermission),
  };
}

function operatorAccess(
  permissionOverrides: PermissionOverrides | null
): EffectiveTeamAccess {
  const overrides = permissionOverrides ?? {};
  return {
    role: "operator",
    customRoleId: null,
    qrOnly: overrides.qr_only === true,
    permissions: OPERATOR_TEAM_PERMISSIONS.filter(
      (permission) => overrides[permission] !== false
    ),
  };
}

export function resolveEffectiveTeamAccess(input: {
  role: TeamMemberRole;
  customRole: CustomRoleInput;
  permissionOverrides: PermissionOverrides | null;
}): EffectiveTeamAccess {
  if (input.role === "admin") return adminAccess();
  if (input.role === "viewer") return viewerAccess();
  if (input.role === "custom") return customAccess(input.customRole);
  if (input.role === "operator") return operatorAccess(input.permissionOverrides);
  return emptyAccess(input.role);
}

function parseRoleName(value: unknown): string | null {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 2 || name.length > 40) {
    return null;
  }
  return name;
}

function parseWritePermissions(value: unknown): TeamWritePermission[] | null {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  return [
    ...new Set(
      value.filter(
        (entry): entry is TeamWritePermission =>
          typeof entry === "string" && isTeamWritePermission(entry)
      )
    ),
  ];
}

type CustomRolePayloadResult =
  | {
      ok: true;
      data: { name: string; permissions: TeamWritePermission[]; qrOnly: boolean };
    }
  | { ok: false; error: string };

export function validateCustomRolePayload(payload: {
  name: unknown;
  permissions: unknown;
  qrOnly: unknown;
}): CustomRolePayloadResult {
  const name = parseRoleName(payload.name);
  if (name === null) {
    return { ok: false, error: "Role name must be between 2 and 40 characters" };
  }
  const permissions = parseWritePermissions(payload.permissions);
  if (permissions === null) {
    return { ok: false, error: "Permissions must be an array" };
  }
  const qrOnly = payload.qrOnly === true;
  if (qrOnly && !permissions.includes("stock:out")) {
    return { ok: false, error: "QR-only roles require stock out" };
  }
  return { ok: true, data: { name, permissions, qrOnly } };
}
