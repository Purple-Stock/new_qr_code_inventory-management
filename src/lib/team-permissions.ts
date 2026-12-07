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

function isTeamWritePermission(value: string): value is TeamWritePermission {
  return (TEAM_WRITE_PERMISSIONS as readonly string[]).includes(value);
}

export function resolveEffectiveTeamAccess(input: {
  role: TeamMemberRole;
  customRole: {
    id: number;
    permissions: TeamWritePermission[];
    qrOnly: boolean;
  } | null;
  permissionOverrides: PermissionOverrides | null;
}): EffectiveTeamAccess {
  if (input.role === "admin") {
    return {
      role: "admin",
      customRoleId: null,
      qrOnly: false,
      permissions: ADMIN_TEAM_PERMISSIONS,
    };
  }

  if (input.role === "viewer") {
    return {
      role: "viewer",
      customRoleId: null,
      qrOnly: false,
      permissions: [],
    };
  }

  if (input.role === "custom") {
    const customRole = input.customRole;
    if (!customRole) {
      return {
        role: "custom",
        customRoleId: null,
        qrOnly: false,
        permissions: [],
      };
    }
    return {
      role: "custom",
      customRoleId: customRole.id,
      qrOnly: customRole.qrOnly,
      permissions: customRole.permissions.filter(isTeamWritePermission),
    };
  }

  const overrides = input.permissionOverrides ?? {};
  const permissions = OPERATOR_TEAM_PERMISSIONS.filter(
    (permission) => overrides[permission] !== false
  );
  return {
    role: "operator",
    customRoleId: null,
    qrOnly: overrides.qr_only === true,
    permissions,
  };
}

export function validateCustomRolePayload(payload: {
  name: unknown;
  permissions: unknown;
  qrOnly: unknown;
}):
  | { ok: true; data: { name: string; permissions: TeamWritePermission[]; qrOnly: boolean } }
  | { ok: false; error: string } {
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (name.length < 2 || name.length > 40) {
    return { ok: false, error: "Role name must be between 2 and 40 characters" };
  }
  const rawPermissions = Array.isArray(payload.permissions)
    ? payload.permissions
    : [];
  const permissions = [
    ...new Set(
      rawPermissions.filter(
        (value): value is TeamWritePermission =>
          typeof value === "string" && isTeamWritePermission(value)
      )
    ),
  ];
  const qrOnly = payload.qrOnly === true;
  if (qrOnly && !permissions.includes("stock:out")) {
    return { ok: false, error: "QR-only roles require stock out" };
  }
  return { ok: true, data: { name, permissions, qrOnly } };
}
