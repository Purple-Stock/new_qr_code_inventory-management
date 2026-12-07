import type { Item, StockTransaction, TeamMemberRole } from "@/db/schema";
import type { TransactionWithDetails } from "@/lib/db/stock-transactions";
import type {
  AdminPipelineStatus,
  AdminTeamDto,
  AvailableUserDto,
  CompanyTeamDto,
  ItemDto,
  LocationDto,
  ManagedUserDto,
  ReportStatsDto,
  StockTransactionDto,
  TeamDto,
  TransactionDto,
} from "@/lib/services/types";
import type { ReportStats } from "@/lib/db/reports";
import {
  parsePermissionOverridesJson,
  parseStoredWritePermissions,
  resolveEffectiveTeamAccess,
} from "@/lib/team-permissions";

function toIsoString(value: Date | string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return new Date(0).toISOString();
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? new Date(0).toISOString()
      : value.toISOString();
  }

  if (typeof value === "number") {
    const timestampMs = value < 1e12 ? value * 1000 : value;
    const date = new Date(timestampMs);
    return Number.isNaN(date.getTime())
      ? new Date(0).toISOString()
      : date.toISOString();
  }

  const sqliteTimestampMatch = value.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/
  );
  if (sqliteTimestampMatch) {
    const parsedSqliteUtc = new Date(
      `${sqliteTimestampMatch[1]}T${sqliteTimestampMatch[2]}Z`
    );
    if (!Number.isNaN(parsedSqliteUtc.getTime())) {
      return parsedSqliteUtc.toISOString();
    }
  }

  const parsedDirectly = new Date(value);
  if (!Number.isNaN(parsedDirectly.getTime())) {
    return parsedDirectly.toISOString();
  }

  const numericValue = Number(value);
  if (Number.isFinite(numericValue)) {
    const timestampMs =
      numericValue < 1e12 ? numericValue * 1000 : numericValue;
    const date = new Date(timestampMs);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }

  return new Date(0).toISOString();
}

export function toItemDto(
  item: Item & { locationName?: string | null }
): ItemDto {
  return {
    id: item.id,
    name: item.name,
    sku: item.sku,
    barcode: item.barcode,
    cost: item.cost,
    price: item.price,
    itemType: item.itemType,
    brand: item.brand,
    photoData: item.photoData,
    initialQuantity: item.initialQuantity,
    currentStock: item.currentStock,
    minimumStock: item.minimumStock,
    maximumStock: item.maximumStock ?? null,
    customFields: item.customFields ?? null,
    teamId: item.teamId,
    locationId: item.locationId,
    locationName: item.locationName ?? null,
    createdAt: toIsoString(item.createdAt),
    updatedAt: toIsoString(item.updatedAt),
  };
}

export function toTeamDto(
  team: {
    id: number;
    name: string;
    notes: string | null;
    userId: number;
    companyId: number | null;
    companyName?: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
  } & Partial<{
    companyName: string | null;
    labelCompanyInfo: string | null;
    labelLogoUrl: string | null;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    stripeSubscriptionStatus: string | null;
    stripePriceId: string | null;
    stripeCurrentPeriodEnd: Date | string | null;
    manualTrialEndsAt: Date | string | null;
    itemCustomFieldSchema:
      { key: string; label: string; active: boolean }[] | null;
    itemCount: number;
    transactionCount: number;
    memberCount: number;
    teamRole: string;
    canDeleteTeam: boolean;
  }>
): TeamDto {
  return {
    id: team.id,
    name: team.name,
    notes: team.notes,
    userId: team.userId,
    companyId: team.companyId,
    companyName: team.companyName ?? null,
    labelCompanyInfo: team.labelCompanyInfo ?? null,
    labelLogoUrl: team.labelLogoUrl ?? null,
    stripeCustomerId: team.stripeCustomerId ?? null,
    stripeSubscriptionId: team.stripeSubscriptionId ?? null,
    stripeSubscriptionStatus: team.stripeSubscriptionStatus ?? null,
    stripePriceId: team.stripePriceId ?? null,
    stripeCurrentPeriodEnd: team.stripeCurrentPeriodEnd
      ? toIsoString(team.stripeCurrentPeriodEnd)
      : null,
    manualTrialEndsAt: team.manualTrialEndsAt
      ? toIsoString(team.manualTrialEndsAt)
      : null,
    itemCustomFieldSchema: team.itemCustomFieldSchema ?? null,
    itemCount: team.itemCount ?? 0,
    transactionCount: team.transactionCount ?? 0,
    memberCount: team.memberCount ?? 0,
    teamRole: team.teamRole,
    canDeleteTeam: team.canDeleteTeam,
    createdAt: toIsoString(team.createdAt),
    updatedAt: toIsoString(team.updatedAt),
  };
}

export function toAdminTeamDto(
  team: Parameters<typeof toTeamDto>[0] & {
    ownerEmail?: string | null;
    adminPipelineStatus?: AdminPipelineStatus | null;
    adminLastEmailSentAt?: Date | string | null;
  }
): AdminTeamDto {
  const base = toTeamDto(team);

  return {
    ...base,
    ownerEmail: team.ownerEmail ?? null,
    adminPipelineStatus: team.adminPipelineStatus ?? null,
    adminLastEmailSentAt: team.adminLastEmailSentAt
      ? toIsoString(team.adminLastEmailSentAt)
      : null,
  };
}

export function toLocationDto(location: {
  id: number;
  name: string;
  description: string | null;
  teamId: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}): LocationDto {
  return {
    id: location.id,
    name: location.name,
    description: location.description,
    teamId: location.teamId,
    createdAt: toIsoString(location.createdAt),
    updatedAt: toIsoString(location.updatedAt),
  };
}

function asTeamMemberRole(role: string): TeamMemberRole {
  if (
    role === "admin" ||
    role === "operator" ||
    role === "viewer" ||
    role === "custom"
  ) {
    return role;
  }
  return "viewer";
}

function customRoleInput(member: {
  role: string;
  customRoleId: number | null;
  customRolePermissionsJson: string | null;
  customRoleQrOnly: boolean | null;
}) {
  if (member.role !== "custom" || member.customRoleId == null) {
    return null;
  }
  return {
    id: member.customRoleId,
    permissions:
      parseStoredWritePermissions(member.customRolePermissionsJson ?? "[]") ?? [],
    qrOnly: member.customRoleQrOnly === true,
  };
}

export function toManagedUserDto(member: {
  userId: number;
  email: string;
  role: string;
  status: string;
  customRoleId: number | null;
  customRoleName: string | null;
  customRolePermissionsJson: string | null;
  customRoleQrOnly: boolean | null;
  permissionOverridesJson: string | null;
}): ManagedUserDto {
  const role = asTeamMemberRole(member.role);
  const permissionOverrides =
    role === "operator"
      ? parsePermissionOverridesJson(member.permissionOverridesJson)
      : null;
  const access = resolveEffectiveTeamAccess({
    role,
    customRole: customRoleInput(member),
    permissionOverrides,
  });
  return {
    userId: member.userId,
    email: member.email,
    role: member.role,
    status: member.status,
    customRoleId: role === "custom" ? member.customRoleId : null,
    customRoleName: role === "custom" ? member.customRoleName : null,
    permissionOverrides,
    qrOnly: access.qrOnly,
    permissions: [...access.permissions],
  };
}

export function toAvailableUserDto(user: {
  id: number;
  email: string;
}): AvailableUserDto {
  return {
    id: user.id,
    email: user.email,
  };
}

export function toCompanyTeamDto(team: {
  id: number;
  name: string;
}): CompanyTeamDto {
  return {
    id: team.id,
    name: team.name,
  };
}

export function toStockTransactionDto(
  transaction: StockTransaction
): StockTransactionDto {
  return {
    id: transaction.id,
    itemId: transaction.itemId,
    teamId: transaction.teamId,
    transactionType: transaction.transactionType,
    quantity: transaction.quantity,
    notes: transaction.notes,
    userId: transaction.userId,
    sourceLocationId: transaction.sourceLocationId,
    destinationLocationId: transaction.destinationLocationId,
    destinationKind: transaction.destinationKind,
    destinationLabel: transaction.destinationLabel,
    counterpartyTeamId: transaction.counterpartyTeamId,
    linkedTransactionId: transaction.linkedTransactionId,
    transferGroupId: transaction.transferGroupId,
    createdAt: toIsoString(transaction.createdAt),
    updatedAt: toIsoString(transaction.updatedAt),
  };
}

export function toTransactionDto(
  transaction: TransactionWithDetails
): TransactionDto {
  return {
    id: transaction.id,
    itemId: transaction.itemId,
    teamId: transaction.teamId,
    transactionType: transaction.transactionType,
    quantity: transaction.quantity,
    notes: transaction.notes,
    userId: transaction.userId,
    sourceLocationId: transaction.sourceLocationId,
    destinationLocationId: transaction.destinationLocationId,
    destinationKind: transaction.destinationKind,
    destinationLabel: transaction.destinationLabel,
    counterpartyTeamId: transaction.counterpartyTeamId,
    linkedTransactionId: transaction.linkedTransactionId,
    transferGroupId: transaction.transferGroupId,
    createdAt: toIsoString(transaction.createdAt),
    updatedAt: toIsoString(transaction.updatedAt),
    item: transaction.item
      ? {
          id: transaction.item.id,
          name: transaction.item.name,
          sku: transaction.item.sku,
          barcode: transaction.item.barcode,
        }
      : null,
    user: transaction.user
      ? {
          id: transaction.user.id,
          email: transaction.user.email,
        }
      : null,
    sourceLocation: transaction.sourceLocation
      ? {
          id: transaction.sourceLocation.id,
          name: transaction.sourceLocation.name,
        }
      : null,
    destinationLocation: transaction.destinationLocation
      ? {
          id: transaction.destinationLocation.id,
          name: transaction.destinationLocation.name,
        }
      : null,
    counterpartyTeam: transaction.counterpartyTeam
      ? {
          id: transaction.counterpartyTeam.id,
          name: transaction.counterpartyTeam.name,
        }
      : null,
  };
}

export function toReportStatsDto(stats: ReportStats): ReportStatsDto {
  return {
    ...stats,
    recentTransactions: stats.recentTransactions.map((transaction) => ({
      ...transaction,
      createdAt: toIsoString(transaction.createdAt),
    })),
  };
}
