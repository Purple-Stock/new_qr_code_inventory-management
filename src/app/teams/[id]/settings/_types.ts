import type {
  AvailableUserDto,
  CompanyTeamDto,
  ManagedUserDto,
  TeamDto,
} from "@/lib/services/types";

export type Team = Pick<
  TeamDto,
  | "id"
  | "name"
  | "notes"
  | "companyId"
  | "companyName"
  | "labelCompanyInfo"
  | "labelLogoUrl"
  | "stripeCustomerId"
  | "stripeSubscriptionId"
  | "itemCustomFieldSchema"
  | "stripeSubscriptionStatus"
  | "stripeCurrentPeriodEnd"
  | "manualTrialEndsAt"
>;

export type ManagedUser = ManagedUserDto;

export type ManagedUserRole = ManagedUserDto["role"];

export type AvailableUser = AvailableUserDto;

export type CompanyTeam = CompanyTeamDto;
