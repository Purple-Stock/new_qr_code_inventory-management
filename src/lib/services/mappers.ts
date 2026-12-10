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

function epochIso(): string {
  return new Date(0).toISOString();
}

function isoFromDate(value: Date): string {
  if (Number.isNaN(value.getTime())) {
    return epochIso();
  }
  return value.toISOString();
}

function isoFromUnixOrMs(value: number): string {
  const timestampMs = value < 1e12 ? value * 1000 : value;
  return isoFromDate(new Date(timestampMs));
}

function isoFromSqliteUtc(value: string): string | null {
  const match = value.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/
  );
  if (!match) {
    return null;
  }
  const parsed = new Date(`${match[1]}T${match[2]}Z`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function isoFromString(value: string): string {
  const sqliteUtc = isoFromSqliteUtc(value);
  if (sqliteUtc) {
    return sqliteUtc;
  }
  const parsedDirectly = new Date(value);
  if (!Number.isNaN(parsedDirectly.getTime())) {
    return parsedDirectly.toISOString();
  }
  const numericValue = Number(value);
  if (Number.isFinite(numericValue)) {
    return isoFromUnixOrMs(numericValue);
  }
  return epochIso();
}

function toIsoString(value: Date | string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return epochIso();
  }
  if (value instanceof Date) {
    return isoFromDate(value);
  }
  if (typeof value === "number") {
    return isoFromUnixOrMs(value);
  }
  return isoFromString(value);
}

function orNull<T>(value: T | null | undefined): T | null {
  if (value === undefined) {
    return null;
  }
  return value;
}

function orZero(value: number | undefined): number {
  if (value === undefined) {
    return 0;
  }
  return value;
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
    maximumStock: orNull(item.maximumStock),
    customFields: orNull(item.customFields),
    teamId: item.teamId,
    locationId: item.locationId,
    locationName: orNull(item.locationName),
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
    companyName: orNull(team.companyName),
    labelCompanyInfo: orNull(team.labelCompanyInfo),
    labelLogoUrl: orNull(team.labelLogoUrl),
    stripeCustomerId: orNull(team.stripeCustomerId),
    stripeSubscriptionId: orNull(team.stripeSubscriptionId),
    stripeSubscriptionStatus: orNull(team.stripeSubscriptionStatus),
    stripePriceId: orNull(team.stripePriceId),
    stripeCurrentPeriodEnd: team.stripeCurrentPeriodEnd
      ? toIsoString(team.stripeCurrentPeriodEnd)
      : null,
    manualTrialEndsAt: team.manualTrialEndsAt
      ? toIsoString(team.manualTrialEndsAt)
      : null,
    itemCustomFieldSchema: orNull(team.itemCustomFieldSchema),
    itemCount: orZero(team.itemCount),
    transactionCount: orZero(team.transactionCount),
    memberCount: orZero(team.memberCount),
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

export function toAvailableUserDto(user: { id: number; email: string }): AvailableUserDto {
  return { id: user.id, email: user.email };
}

export function toCompanyTeamDto(team: { id: number; name: string }): CompanyTeamDto {
  return { id: team.id, name: team.name };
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
