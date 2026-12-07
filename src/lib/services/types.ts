import type { ErrorCode } from "@/lib/errors";
import type {
  ItemCustomFields,
  StockTransactionType,
  TeamItemCustomFieldSchemaEntry,
} from "@/db/schema";
import type {
  PermissionOverrides,
  TeamPermission,
  TeamWritePermission,
} from "@/lib/team-permissions";

export type ServiceError = {
  status: number;
  errorCode: ErrorCode;
  error: string;
};

export type ServiceResult<T> =
  { ok: true; data: T } | { ok: false; error: ServiceError };

export type ItemDto = {
  id: number;
  name: string | null;
  sku: string | null;
  barcode: string | null;
  cost: number | null;
  price: number | null;
  itemType: string | null;
  brand: string | null;
  photoData: string | null;
  initialQuantity: number | null;
  currentStock: number | null;
  minimumStock: number | null;
  maximumStock: number | null;
  customFields?: ItemCustomFields | null;
  teamId: number;
  locationId: number | null;
  locationName?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TeamDto = {
  id: number;
  name: string;
  notes: string | null;
  userId: number;
  companyId: number | null;
  companyName: string | null;
  labelCompanyInfo: string | null;
  labelLogoUrl: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  stripeSubscriptionStatus: string | null;
  stripePriceId: string | null;
  stripeCurrentPeriodEnd: string | null;
  manualTrialEndsAt: string | null;
  itemCustomFieldSchema?: TeamItemCustomFieldSchemaEntry[] | null;
  itemCount: number;
  transactionCount: number;
  memberCount: number;
  teamRole?: string;
  canDeleteTeam?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AdminPipelineStatus =
  "inactive" | "trial" | "risk" | "active" | "lost";

export type AdminTeamDto = TeamDto & {
  ownerEmail: string | null;
  adminPipelineStatus: AdminPipelineStatus | null;
  adminLastEmailSentAt: string | null;
};

export type LocationDto = {
  id: number;
  name: string;
  description: string | null;
  teamId: number;
  createdAt: string;
  updatedAt: string;
};

export type CompanyRoleDto = {
  id: number;
  companyId: number;
  name: string;
  permissions: TeamWritePermission[];
  qrOnly: boolean;
};

export type ManagedUserDto = {
  userId: number;
  email: string;
  role: string;
  status: string;
  customRoleId: number | null;
  customRoleName: string | null;
  permissionOverrides: PermissionOverrides | null;
  qrOnly: boolean;
  permissions: TeamPermission[];
};

export type AvailableUserDto = {
  id: number;
  email: string;
};

export type AdminUserDto = {
  id: number;
  email: string;
  role: string;
  companyName: string | null;
  createdAt: string;
};

export type CompanyTeamDto = {
  id: number;
  name: string;
};

export type ReportStatsDto = {
  totalItems: number;
  totalLocations: number;
  totalTransactions: number;
  totalStockValue: number;
  lowStockItems: number;
  outOfStockItems: number;
  transactionsByType: {
    stock_in: number;
    stock_out: number;
    adjust: number;
    move: number;
  };
  recentTransactions: Array<{
    id: number;
    transactionType: StockTransactionType;
    quantity: number;
    createdAt: string;
    itemName: string | null;
  }>;
  topItemsByValue: Array<{
    id: number;
    name: string | null;
    sku: string | null;
    currentStock: number | null;
    price: number | null;
    totalValue: number;
  }>;
  stockByLocation: Array<{
    locationId: number | null;
    locationName: string | null;
    itemCount: number;
    totalStock: number;
    totalValue: number;
  }>;
  transactionsByDate: Array<{
    date: string;
    stock_in: number;
    stock_out: number;
    adjust: number;
    move: number;
  }>;
};

export type StockTransactionDto = {
  id: number;
  itemId: number;
  teamId: number;
  transactionType: StockTransactionType;
  quantity: number;
  notes: string | null;
  userId: number;
  sourceLocationId: number | null;
  destinationLocationId: number | null;
  destinationKind: "location" | "team" | "external" | null;
  destinationLabel: string | null;
  counterpartyTeamId: number | null;
  linkedTransactionId: number | null;
  transferGroupId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TransactionDto = StockTransactionDto & {
  item: {
    id: number;
    name: string | null;
    sku: string | null;
    barcode: string | null;
  } | null;
  user: {
    id: number;
    email: string;
  } | null;
  sourceLocation: {
    id: number;
    name: string;
  } | null;
  destinationLocation: {
    id: number;
    name: string;
  } | null;
  counterpartyTeam: {
    id: number;
    name: string;
  } | null;
};
