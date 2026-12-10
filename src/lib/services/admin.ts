import { randomBytes } from "node:crypto";
import {
  countTeamsOwnedByUser,
  createUser,
  deleteUserAccount,
  findUserByEmail,
  findUserById,
  listUsersOrdered,
  updateUserEmail,
  updateUserPassword,
  updateUserRole,
} from "@/lib/db/users";
import type { User, UserRole } from "@/db/schema";
import { getAdminTeamsByIds, getAdminTeamsWithStats } from "@/lib/db/admin";
import {
  ensureActiveCompanyForUser,
  getActiveCompanyIdForUser,
  getPrimaryCompanyNamesByUserIds,
  updateCompanyName,
} from "@/lib/db/companies";
import { onboardCompanyOwner } from "@/lib/db/onboarding";
import { createTeam, deleteTeam, getTeamWithStats, updateTeam } from "@/lib/db/teams";
import { isUniqueConstraintError } from "@/lib/error-utils";
import {
  ADMIN_PIPELINE_STATUSES,
  type AdminPipelineStatus,
  insertAdminEmailCampaignLog,
  markAdminTeamEmailSent,
  upsertAdminTeamNote,
  upsertAdminTeamPipelineStatus,
} from "@/lib/db/admin-internal";
import { ERROR_CODES } from "@/lib/errors";
import { sendResendEmail } from "@/lib/email/resend";
import { escapeHtml } from "@/lib/email/chrome";
import { ensureSuperAdminAccess } from "@/lib/services/super-admin-access";
import { notifyNewUserRegistered } from "@/lib/services/new-user-alert";
import { isValidEmail, normalizeEmail } from "@/lib/validation";
import {
  conflictValidationServiceError,
  internalServiceError,
  makeServiceError,
  notFoundServiceError,
  validationServiceError,
} from "@/lib/services/errors";
import { parseOptionalTrimmedString } from "@/lib/contracts/parse-helpers";
import { toAdminTeamDto } from "@/lib/services/mappers";
import type { AdminTeamDto, AdminUserDto, ServiceResult } from "@/lib/services/types";

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const BLOCKED_TEAM_DELETE_SUBSCRIPTION_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "canceling",
]);

type CreateTeamForUserPayload = {
  email: string;
  teamName: string;
  notes: string | null;
};

type CreateTeamForUserAsSuperAdminResult = {
  team: AdminTeamDto;
  user:
    | { id: number; email: string; created: false }
    | { id: number; email: string; created: true; temporaryPassword: string };
};

const MANAGEABLE_USER_ROLES = new Set<UserRole>(["admin", "operator", "viewer"]);

type CreateUserPayload = {
  email: string;
  companyName: string;
  password?: string;
};

type UpdateUserPayload = {
  email?: string;
  role?: UserRole;
  companyName?: string;
  password?: string;
};

type AdminTeamUpdatePayload = {
  name?: string;
  notes?: string | null;
  companyName?: string;
};

type AdminTeamRecord = Awaited<ReturnType<typeof getAdminTeamsByIds>>[number];

type CampaignSent = {
  teamId: number;
  teamName: string;
  email: string;
  emailId: string;
};

type CampaignSkipped = {
  teamId: number;
  teamName: string;
  email: string | null;
  reason: string;
};

type CampaignDelivery =
  | { kind: "sent"; value: CampaignSent }
  | { kind: "skipped"; value: CampaignSkipped };

function toAdminUserDto(
  user: {
    id: number;
    email: string;
    role: string;
    createdAt: Date | string;
  },
  companyName: string | null = null
): AdminUserDto {
  const createdAt =
    user.createdAt instanceof Date
      ? user.createdAt.toISOString()
      : new Date(user.createdAt).toISOString();

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    companyName,
    createdAt,
  };
}

function failValidation(message: string): ServiceResult<never> {
  return { ok: false, error: validationServiceError(message) };
}

function userNotFoundResult(): ServiceResult<never> {
  return { ok: false, error: notFoundServiceError(ERROR_CODES.USER_NOT_FOUND, "User not found") };
}

function teamNotFoundResult(): ServiceResult<never> {
  return { ok: false, error: notFoundServiceError(ERROR_CODES.TEAM_NOT_FOUND, "Team not found") };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function catchInternalError(
  error: unknown,
  logMessage: string,
  internalMessage: string
): ServiceResult<never> {
  console.error(logMessage, error);
  return {
    ok: false,
    error: internalServiceError(`${internalMessage}: ${errorMessage(error)}`),
  };
}

function uniqueConstraintOrInternalError(params: {
  error: unknown;
  conflictMessage: string;
  logMessage: string;
  internalMessage: string;
}): ServiceResult<never> {
  if (isUniqueConstraintError(params.error)) {
    return {
      ok: false,
      error: conflictValidationServiceError(params.conflictMessage),
    };
  }

  return catchInternalError(params.error, params.logMessage, params.internalMessage);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRequiredRecord(payload: unknown): ServiceResult<Record<string, unknown>> {
  if (!isRecord(payload)) {
    return failValidation("Invalid request payload");
  }
  return { ok: true, data: payload };
}

function parseNormalizedEmail(value: string): ServiceResult<string> {
  const email = normalizeEmail(value);
  if (!isValidEmail(email)) {
    return failValidation("Invalid email format");
  }
  return { ok: true, data: email };
}

function readRequiredEmail(value: unknown): ServiceResult<string> {
  if (typeof value !== "string") {
    return failValidation("Email is required");
  }
  return parseNormalizedEmail(value);
}

function readOptionalEmail(value: unknown): ServiceResult<string | undefined> {
  if (value === undefined) {
    return { ok: true, data: undefined };
  }
  if (typeof value !== "string") {
    return failValidation("Email must be a string");
  }
  return parseNormalizedEmail(value);
}

function readRequiredTrimmedString(
  value: unknown,
  requiredMessage: string
): ServiceResult<string> {
  if (typeof value !== "string") {
    return failValidation(requiredMessage);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return failValidation(requiredMessage);
  }
  return { ok: true, data: trimmed };
}

function readOptionalPresentTrimmedString(
  value: unknown,
  typeMessage: string,
  emptyMessage: string
): ServiceResult<string | undefined> {
  if (value === undefined) {
    return { ok: true, data: undefined };
  }
  if (typeof value !== "string") {
    return failValidation(typeMessage);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return failValidation(emptyMessage);
  }
  return { ok: true, data: trimmed };
}

function readOptionalMinLengthPassword(
  value: unknown,
  minLength: number
): ServiceResult<string | undefined> {
  if (value === undefined || value === null) {
    return { ok: true, data: undefined };
  }
  if (typeof value !== "string" || value.trim().length < minLength) {
    return failValidation(`Password must be at least ${minLength} characters`);
  }
  return { ok: true, data: value.trim() };
}

function readOptionalNotes(value: unknown): ServiceResult<string | null | undefined> {
  const parsed = parseOptionalTrimmedString(value);
  return parsed.ok ? { ok: true, data: parsed.data } : failValidation("Notes must be a string");
}

function readCreateTeamNotes(value: unknown): ServiceResult<string | null> {
  const parsed = readOptionalNotes(value);
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, data: parsed.data ?? null };
}

function omitUndefinedFields<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, fieldValue]) => fieldValue !== undefined)
  ) as T;
}

function parseManageableUserRole(value: unknown): ServiceResult<UserRole> {
  if (typeof value !== "string") {
    return failValidation("Role is required");
  }

  if (!MANAGEABLE_USER_ROLES.has(value as UserRole)) {
    return failValidation("Invalid user role");
  }

  return { ok: true, data: value as UserRole };
}

function readOptionalManageableUserRole(
  value: unknown
): ServiceResult<UserRole | undefined> {
  if (value === undefined) {
    return { ok: true, data: undefined };
  }
  return parseManageableUserRole(value);
}

function thenService<A, B>(
  parsed: ServiceResult<A>,
  next: (value: A) => ServiceResult<B>
): ServiceResult<B> {
  if (!parsed.ok) {
    return parsed;
  }
  return next(parsed.data);
}

function parseWithRequiredEmail<T>(
  payload: unknown,
  finish: (record: Record<string, unknown>, email: string) => ServiceResult<T>
): ServiceResult<T> {
  const record = readRequiredRecord(payload);
  if (!record.ok) {
    return record;
  }
  const email = readRequiredEmail(record.data.email);
  if (!email.ok) {
    return email;
  }
  return finish(record.data, email.data);
}

function parseCreateUserPayload(payload: unknown): ServiceResult<CreateUserPayload> {
  return parseWithRequiredEmail(payload, finishCreateUser);
}

function finishCreateUser(
  record: Record<string, unknown>,
  email: string
): ServiceResult<CreateUserPayload> {
  return thenService(
    readRequiredTrimmedString(record.companyName, "Company name is required"),
    (companyName) =>
      thenService(readOptionalMinLengthPassword(record.password, 6), (password) => ({
        ok: true,
        data: { email, companyName, password },
      }))
  );
}

function parseUpdateUserPayload(payload: unknown): ServiceResult<UpdateUserPayload> {
  const record = readRequiredRecord(payload);
  if (!record.ok) {
    return record;
  }

  const email = readOptionalEmail(record.data.email);
  if (!email.ok) {
    return email;
  }

  const role = readOptionalManageableUserRole(record.data.role);
  if (!role.ok) {
    return role;
  }

  const password = readOptionalMinLengthPassword(record.data.password, 8);
  if (!password.ok) {
    return password;
  }

  const companyName = readOptionalPresentTrimmedString(
    record.data.companyName,
    "Company name must be a string",
    "Company name is required"
  );
  if (!companyName.ok) {
    return companyName;
  }

  const parsed = omitUndefinedFields({
    email: email.data,
    role: role.data,
    password: password.data,
    companyName: companyName.data,
  });
  if (Object.keys(parsed).length === 0) {
    return failValidation("No fields to update");
  }

  return { ok: true, data: parsed };
}

function parseCreateTeamForUserPayload(
  payload: unknown
): ServiceResult<CreateTeamForUserPayload> {
  return parseWithRequiredEmail(payload, finishCreateTeamForUser);
}

function finishCreateTeamForUser(
  record: Record<string, unknown>,
  email: string
): ServiceResult<CreateTeamForUserPayload> {
  return thenService(
    readRequiredTrimmedString(record.teamName, "Team name is required"),
    (teamName) =>
      thenService(readCreateTeamNotes(record.notes), (notes) => ({
        ok: true,
        data: { email, teamName, notes },
      }))
  );
}

function toPositiveInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < 1) return fallback;
  return parsed;
}

function isNonSubscriberStatus(status: string | null | undefined) {
  return !status || status === "canceled" || status === "incomplete_expired";
}

function messageToHtml(message: string) {
  return escapeHtml(message)
    .replace(
      /(https?:\/\/[^\s<]+)/g,
      (url) =>
        `<a href="${url}" style="color:#5b3df5;text-decoration:none;font-weight:700;">${url}</a>`
    )
    .split("\n").join("<br />");
}

function buildCampaignHtml(params: {
  teamName: string;
  message: string;
  ctaUrl?: string;
  ctaLabel?: string;
}) {
  const safeTeamName = escapeHtml(params.teamName);
  const safeCtaUrl = params.ctaUrl ? escapeHtml(params.ctaUrl) : null;
  const safeCtaLabel = params.ctaLabel ? escapeHtml(params.ctaLabel) : "Ativar assinatura";
  const currentYear = new Date().getFullYear();

  return `
    <div style="margin:0;padding:0;background:#f4f2ff;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f4f2ff;margin:0;padding:0;width:100%;">
        <tr>
          <td align="center" style="padding:32px 16px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:680px;width:100%;">
              <tr>
                <td style="padding:0 0 18px;">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;">
                    <tr>
                      <td align="left">
                        <span style="display:inline-block;padding:10px 16px;border-radius:999px;background:#efe9ff;border:1px solid #dccfff;color:#5b3df5;font-family:Poppins,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;">
                          Purple Stock
                        </span>
                      </td>
                      <td align="right" style="font-family:Poppins,Arial,sans-serif;font-size:13px;color:#6f6787;">
                        Estoque com QR Code
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="border-radius:28px;background:linear-gradient(135deg,#f7f3ff 0%,#ffffff 54%,#eef4ff 100%);border:1px solid #e6dcff;padding:40px 36px 28px;box-shadow:0 24px 60px rgba(88,63,180,0.10);">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;">
                    <tr>
                      <td style="padding:0 0 20px;">
                        <div style="width:64px;height:64px;border-radius:20px;background:linear-gradient(135deg,#6d47ff 0%,#3d7cff 100%);text-align:center;line-height:64px;font-family:Poppins,Arial,sans-serif;font-size:24px;font-weight:700;color:#ffffff;box-shadow:0 14px 28px rgba(79,70,229,0.25);">
                          PS
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:40px;line-height:1.05;font-weight:700;color:#131a2d;letter-spacing:-0.03em;">
                        Bem vindo Time ${safeTeamName}
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 0 24px;font-family:Poppins,Arial,sans-serif;font-size:17px;line-height:1.7;color:#4f566b;">
                        Centralize seu estoque, acompanhe movimentacoes e tenha um canal direto com o time Purple Stock para acelerar a ativacao.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 0 24px;">
                        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-radius:22px;background:#ffffff;border:1px solid #ece6ff;">
                          <tr>
                            <td style="padding:24px;font-family:Poppins,Arial,sans-serif;font-size:16px;line-height:1.85;color:#1d2438;">
                              ${messageToHtml(params.message)}
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                    ${
                      safeCtaUrl
                        ? `<tr>
                            <td style="padding:0 0 24px;">
                              <a href="${safeCtaUrl}" style="display:inline-block;padding:15px 22px;border-radius:14px;background:#5b3df5;color:#ffffff;text-decoration:none;font-family:Poppins,Arial,sans-serif;font-size:15px;font-weight:700;box-shadow:0 14px 30px rgba(91,61,245,0.22);">
                                ${safeCtaLabel}
                              </a>
                            </td>
                          </tr>`
                        : ""
                    }
                    <tr>
                      <td style="padding:0 0 18px;">
                        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;">
                          <tr>
                            <td style="padding:0 12px 0 0;">
                              <div style="padding:16px 18px;border-radius:18px;background:#f6f2ff;border:1px solid #e7dcff;font-family:Poppins,Arial,sans-serif;">
                                <div style="font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#7258d5;padding-bottom:6px;">
                                  Agendar demo
                                </div>
                                <div style="font-size:14px;line-height:1.6;color:#374151;">
                                  Fale direto com o time para tirar duvidas, validar fluxo e destravar implantacao.
                                </div>
                              </div>
                            </td>
                            <td style="padding:0 0 0 12px;">
                              <div style="padding:16px 18px;border-radius:18px;background:#eef5ff;border:1px solid #d9e8ff;font-family:Poppins,Arial,sans-serif;">
                                <div style="font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#3e6fe0;padding-bottom:6px;">
                                  Suporte rapido
                                </div>
                                <div style="font-size:14px;line-height:1.6;color:#374151;">
                                  WhatsApp <a href="https://wa.me/5511995597242" style="color:#3e6fe0;text-decoration:none;font-weight:700;">(11) 99559-7242</a>
                                </div>
                              </div>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:18px 8px 0;font-family:Poppins,Arial,sans-serif;font-size:12px;line-height:1.7;color:#7a7392;text-align:center;">
                  Purple Stock • ${currentYear}<br />
                  Plataforma para controle de estoque, inventario e operacao com QR Code.<br />
                  <a href="https://www.purplestock.com.br" style="color:#5b3df5;text-decoration:none;font-weight:700;">www.purplestock.com.br</a><br />
                  Se preferir, basta responder este email. Sua mensagem sera recebida pelo nosso time.
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </div>
  `;
}

function mapAdminEmailProviderError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();

  if (normalized.includes("domain is not verified")) {
    return makeServiceError(
      502,
      ERROR_CODES.EMAIL_PROVIDER_ERROR,
      "O dominio purplestock.com.br ainda nao foi verificado no Resend. Verifique o dominio em https://resend.com/domains antes de enviar emails pelo admin."
    );
  }

  if (normalized.includes("resend send failed")) {
    return makeServiceError(
      502,
      ERROR_CODES.EMAIL_PROVIDER_ERROR,
      `Falha no envio via Resend. Detalhe: ${message.replace(/^Resend send failed:\s*/i, "")}`
    );
  }

  return makeServiceError(502, ERROR_CODES.EMAIL_PROVIDER_ERROR, "Failed to send email via Resend");
}

function requirePositiveTeamId(teamId: number): ServiceResult<number> {
  if (!Number.isInteger(teamId) || teamId < 1) {
    return failValidation("Valid teamId is required");
  }
  return { ok: true, data: teamId };
}

function requireCampaignCopy(
  subject: string,
  message: string
): ServiceResult<{ subject: string; message: string }> {
  const trimmedSubject = subject.trim();
  const trimmedMessage = message.trim();
  if (!trimmedSubject) {
    return failValidation("Subject is required");
  }
  if (!trimmedMessage) {
    return failValidation("Message is required");
  }
  return { ok: true, data: { subject: trimmedSubject, message: trimmedMessage } };
}

function trimOptional(value: string | undefined): string | undefined {
  return value?.trim();
}

function readTrimmedEnv(name: string): string | undefined {
  return process.env[name]?.trim();
}

function readResendEnv(): ServiceResult<{ apiKey: string; from: string }> {
  const apiKey = readTrimmedEnv("RESEND_API_KEY");
  const from = readTrimmedEnv("RESEND_FROM_EMAIL");
  if (!apiKey || !from) {
    return {
      ok: false,
      error: makeServiceError(
        500,
        ERROR_CODES.EMAIL_NOT_CONFIGURED,
        "RESEND_API_KEY and RESEND_FROM_EMAIL must be configured"
      ),
    };
  }
  return { ok: true, data: { apiKey, from } };
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function uniquePositiveTeamIds(teamIds: number[]): number[] {
  return [...new Set(teamIds.filter(isPositiveInteger))];
}

function campaignDisplayName(team: { companyName: string | null; name: string }): string {
  return team.companyName || team.name;
}

function campaignPlainText(message: string, ctaUrl?: string, ctaLabel?: string): string {
  if (!ctaUrl) {
    return message;
  }
  const label = ctaLabel || "Ativar assinatura";
  return `${message}\n\n${label}: ${ctaUrl}`;
}

async function requireAdminTeamById(teamId: number): Promise<ServiceResult<AdminTeamRecord>> {
  const teams = await getAdminTeamsByIds([teamId]);
  const team = teams[0];
  if (!team) {
    return teamNotFoundResult();
  }
  return { ok: true, data: team };
}

function requireTeamOwnerEmail(ownerEmail: string | null): ServiceResult<string> {
  if (!ownerEmail) {
    return failValidation("Client has no email configured");
  }
  return { ok: true, data: ownerEmail };
}

export async function getAllTeamsForSuperAdmin(params: {
  requestUserId: number | null;
  page?: string;
  pageSize?: string;
  search?: string;
}): Promise<
  ServiceResult<{
    teams: AdminTeamDto[];
    pagination: {
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    };
  }>
> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  const page = toPositiveInteger(params.page, DEFAULT_PAGE);
  const pageSize = Math.min(toPositiveInteger(params.pageSize, DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);

  try {
    const { teams, total } = await getAdminTeamsWithStats({
      page,
      pageSize,
      search: params.search,
    });

    console.info("[AUDIT] super_admin_read_all_teams", {
      requestUserId: params.requestUserId,
      page,
      pageSize,
      search: params.search ?? null,
      total,
      at: new Date().toISOString(),
    });

    const totalPages = total === 0 ? 1 : Math.ceil(total / pageSize);

    return {
      ok: true,
      data: {
        teams: teams.map(toAdminTeamDto),
        pagination: {
          page,
          pageSize,
          total,
          totalPages,
        },
      },
    };
  } catch (error) {
    console.error("Error fetching teams for super admin:", error);
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: internalServiceError(`An error occurred while fetching teams for super admin: ${message}`),
    };
  }
}

export async function getAdminUsersForSuperAdmin(params: {
  requestUserId: number | null;
}): Promise<ServiceResult<{ users: AdminUserDto[] }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  try {
    const rows = await listUsersOrdered();
    const companyNamesByUserId = await getPrimaryCompanyNamesByUserIds(
      rows.map((user) => user.id)
    );

    console.info("[AUDIT] super_admin_read_admin_users", {
      requestUserId: params.requestUserId,
      total: rows.length,
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: {
        users: rows.map((user) =>
          toAdminUserDto(user, companyNamesByUserId.get(user.id) ?? null)
        ),
      },
    };
  } catch (error) {
    console.error("Error fetching admin users for super admin:", error);
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: internalServiceError(
        `An error occurred while fetching admin users for super admin: ${message}`
      ),
    };
  }
}

export async function createUserAsSuperAdmin(params: {
  requestUserId: number | null;
  payload: unknown;
}): Promise<
  ServiceResult<{
    user: AdminUserDto;
    temporaryPassword: string;
  }>
> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  const parsed = parseCreateUserPayload(params.payload);
  if (!parsed.ok) {
    return parsed;
  }

  const existingUser = await findUserByEmail(parsed.data.email);
  if (existingUser) {
    return {
      ok: false,
      error: conflictValidationServiceError("A user with this email already exists"),
    };
  }

  try {
    const temporaryPassword =
      parsed.data.password ?? randomBytes(18).toString("base64url");
    const { user: createdUser, company } = await onboardCompanyOwner({
      email: parsed.data.email,
      password: temporaryPassword,
      companyName: parsed.data.companyName,
    });

    await notifyNewUserRegistered({
      email: createdUser.email,
      companyName: company.name,
      source: "super_admin",
    });

    console.info("[AUDIT] super_admin_create_user", {
      requestUserId: params.requestUserId,
      userId: createdUser.id,
      email: createdUser.email,
      role: createdUser.role,
      companyId: company.id,
      companyName: company.name,
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: {
        user: toAdminUserDto(createdUser, company.name),
        temporaryPassword,
      },
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return {
        ok: false,
        error: conflictValidationServiceError("A user with this email already exists"),
      };
    }

    console.error("Error creating user as super admin:", error);
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: internalServiceError(`An error occurred while creating the user: ${message}`),
    };
  }
}

async function maybeUpdateUserEmail(
  existingUser: User,
  email: string | undefined
): Promise<ServiceResult<User>> {
  if (!email || email === existingUser.email) {
    return { ok: true, data: existingUser };
  }

  const duplicate = await findUserByEmail(email);
  if (duplicate && duplicate.id !== existingUser.id) {
    return {
      ok: false,
      error: conflictValidationServiceError("A user with this email already exists"),
    };
  }

  const emailUpdated = await updateUserEmail(existingUser.id, email);
  if (!emailUpdated) {
    return { ok: false, error: internalServiceError("Failed to update user email") };
  }
  return { ok: true, data: emailUpdated };
}

async function maybeUpdateUserRole(user: User, role: UserRole | undefined): Promise<User> {
  if (!role || role === user.role) {
    return user;
  }
  return updateUserRole(user.id, role);
}

async function maybeUpdateUserPassword(
  user: User,
  password: string | undefined
): Promise<User> {
  if (!password) {
    return user;
  }
  return updateUserPassword(user.id, password);
}

async function currentCompanyNameForUser(userId: number): Promise<string | null> {
  const names = await getPrimaryCompanyNamesByUserIds([userId]);
  return names.get(userId) ?? null;
}

async function maybeUpdateUserCompanyName(
  userId: number,
  companyName: string | undefined,
  currentCompanyName: string | null
): Promise<ServiceResult<string | null>> {
  if (!companyName) {
    return { ok: true, data: currentCompanyName };
  }

  const companyId = await getActiveCompanyIdForUser(userId);
  if (!companyId) {
    return failValidation("User is not linked to a company");
  }

  await updateCompanyName(companyId, companyName);
  return { ok: true, data: companyName };
}

export async function updateUserAsSuperAdmin(params: {
  requestUserId: number | null;
  userId: number;
  payload: unknown;
}): Promise<ServiceResult<{ user: AdminUserDto }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  const parsed = parseUpdateUserPayload(params.payload);
  if (!parsed.ok) {
    return parsed;
  }

  const existingUser = await findUserById(params.userId);
  if (!existingUser) {
    return userNotFoundResult();
  }

  try {
    const emailResult = await maybeUpdateUserEmail(existingUser, parsed.data.email);
    if (!emailResult.ok) {
      return emailResult;
    }

    const withRole = await maybeUpdateUserRole(emailResult.data, parsed.data.role);
    const updatedUser = await maybeUpdateUserPassword(withRole, parsed.data.password);
    const companyNameResult = await maybeUpdateUserCompanyName(
      updatedUser.id,
      parsed.data.companyName,
      await currentCompanyNameForUser(updatedUser.id)
    );
    if (!companyNameResult.ok) {
      return companyNameResult;
    }

    console.info("[AUDIT] super_admin_update_user", {
      requestUserId: params.requestUserId,
      userId: updatedUser.id,
      email: updatedUser.email,
      role: updatedUser.role,
      companyName: companyNameResult.data,
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: { user: toAdminUserDto(updatedUser, companyNameResult.data) },
    };
  } catch (error) {
    return uniqueConstraintOrInternalError({
      error,
      conflictMessage: "A user with this email already exists",
      logMessage: "Error updating user as super admin:",
      internalMessage: "An error occurred while updating the user",
    });
  }
}

export async function deleteUserAsSuperAdmin(params: {
  requestUserId: number | null;
  userId: number;
}): Promise<ServiceResult<{ userId: number }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  if (params.requestUserId === params.userId) {
    return {
      ok: false,
      error: makeServiceError(
        409,
        ERROR_CODES.VALIDATION_ERROR,
        "Cannot delete the authenticated user"
      ),
    };
  }

  const existingUser = await findUserById(params.userId);
  if (!existingUser) {
    return {
      ok: false,
      error: notFoundServiceError(ERROR_CODES.USER_NOT_FOUND, "User not found"),
    };
  }

  const ownedTeams = await countTeamsOwnedByUser(params.userId);
  if (ownedTeams > 0) {
    return {
      ok: false,
      error: makeServiceError(
        409,
        ERROR_CODES.VALIDATION_ERROR,
        "Cannot delete user who owns teams. Reassign or delete teams first."
      ),
    };
  }

  try {
    const deleted = await deleteUserAccount(params.userId);
    if (!deleted) {
      return {
        ok: false,
        error: internalServiceError("Failed to delete user"),
      };
    }

    console.info("[AUDIT] super_admin_delete_user", {
      requestUserId: params.requestUserId,
      userId: params.userId,
      at: new Date().toISOString(),
    });

    return { ok: true, data: { userId: params.userId } };
  } catch (error) {
    console.error("Error deleting user as super admin:", error);
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: internalServiceError(`An error occurred while deleting the user: ${message}`),
    };
  }
}

export async function createTeamForUserAsSuperAdmin(params: {
  requestUserId: number | null;
  payload: unknown;
}): Promise<ServiceResult<CreateTeamForUserAsSuperAdminResult>> {
  try {
    const access = await ensureSuperAdminAccess(params.requestUserId);
    if (!access.ok) {
      return access;
    }

    const parsed = parseCreateTeamForUserPayload(params.payload);
    if (!parsed.ok) {
      return parsed;
    }

    let targetUser = await findUserByEmail(parsed.data.email);
    let user: CreateTeamForUserAsSuperAdminResult["user"];

    if (targetUser) {
      user = { id: targetUser.id, email: targetUser.email, created: false };
    } else {
      const temporaryPassword = randomBytes(18).toString("base64url");
      targetUser = await createUser({
        email: parsed.data.email,
        password: temporaryPassword,
        role: "admin",
      });
      user = {
        id: targetUser.id,
        email: targetUser.email,
        created: true,
        temporaryPassword,
      };
      await notifyNewUserRegistered({
        email: targetUser.email,
        source: "super_admin",
      });
    }

    let companyId = await getActiveCompanyIdForUser(targetUser.id);
    if (!companyId) {
      companyId = await ensureActiveCompanyForUser(targetUser.id);
    }

    const team = await createTeam({
      name: parsed.data.teamName,
      notes: parsed.data.notes,
      userId: targetUser.id,
      companyId,
    });
    const teamStats = await getTeamWithStats(team.id);
    if (!teamStats) {
      return {
        ok: false,
        error: internalServiceError("An error occurred while creating the team for user"),
      };
    }

    console.info("[AUDIT] super_admin_create_team_for_user", {
      requestUserId: params.requestUserId,
      targetUserId: targetUser.id,
      teamId: team.id,
      createdUser: user.created,
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: {
        team: toAdminTeamDto({
          ...teamStats,
          ownerEmail: targetUser.email,
          adminPipelineStatus: null,
          adminLastEmailSentAt: null,
        }),
        user,
      },
    };
  } catch (error) {
    console.error("Error creating team for user as super admin:", error);
    return {
      ok: false,
      error: internalServiceError("An error occurred while creating the team for user"),
    };
  }
}

function parseAdminTeamUpdatePayload(payload: unknown): ServiceResult<AdminTeamUpdatePayload> {
  const record = readRequiredRecord(payload);
  if (!record.ok) {
    return record;
  }

  const name = readOptionalPresentTrimmedString(
    record.data.name,
    "Team name must be a string",
    "Team name is required"
  );
  if (!name.ok) {
    return name;
  }

  const notes = readOptionalNotes(record.data.notes);
  if (!notes.ok) {
    return notes;
  }

  const companyName = readOptionalPresentTrimmedString(
    record.data.companyName,
    "Company name must be a string",
    "Company name is required"
  );
  if (!companyName.ok) {
    return companyName;
  }

  const result = omitUndefinedFields({
    name: name.data,
    notes: notes.data,
    companyName: companyName.data,
  });
  if (Object.keys(result).length === 0) {
    return failValidation("At least one field must be provided");
  }

  return { ok: true, data: result };
}

function parseAdminTeamDeletePayload(payload: unknown): ServiceResult<{ force: boolean }> {
  if (payload === undefined || payload === null) {
    return { ok: true, data: { force: false } };
  }

  if (!isRecord(payload)) {
    return { ok: false, error: validationServiceError("Invalid request payload") };
  }

  if (payload.force !== undefined && typeof payload.force !== "boolean") {
    return { ok: false, error: validationServiceError("force must be a boolean") };
  }

  return { ok: true, data: { force: payload.force === true } };
}

async function applyAdminTeamUpdates(
  teamId: number,
  existingTeam: { companyId: number | null },
  parsed: AdminTeamUpdatePayload
): Promise<ServiceResult<void>> {
  const { companyName, ...teamFields } = parsed;
  if (Object.keys(teamFields).length > 0) {
    await updateTeam(teamId, teamFields);
  }
  if (companyName === undefined) {
    return { ok: true, data: undefined };
  }
  if (!existingTeam.companyId) {
    return failValidation("Team is not linked to a company");
  }
  await updateCompanyName(existingTeam.companyId, companyName);
  return { ok: true, data: undefined };
}

export async function updateTeamAsSuperAdmin(params: {
  requestUserId: number | null;
  teamId: number;
  payload: unknown;
}): Promise<ServiceResult<{ team: AdminTeamDto }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  const parsed = parseAdminTeamUpdatePayload(params.payload);
  if (!parsed.ok) {
    return parsed;
  }

  const existingTeam = await getTeamWithStats(params.teamId);
  if (!existingTeam) {
    return teamNotFoundResult();
  }

  try {
    const applied = await applyAdminTeamUpdates(params.teamId, existingTeam, parsed.data);
    if (!applied.ok) {
      return applied;
    }

    const [updatedTeam] = await getAdminTeamsByIds([params.teamId]);
    if (!updatedTeam) {
      return teamNotFoundResult();
    }

    console.info("[AUDIT] super_admin_update_team", {
      requestUserId: params.requestUserId,
      teamId: params.teamId,
      fields: Object.keys(parsed.data),
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: { team: toAdminTeamDto(updatedTeam) },
    };
  } catch (error) {
    return uniqueConstraintOrInternalError({
      error,
      conflictMessage: "A team with this name already exists",
      logMessage: "Error updating team as super admin:",
      internalMessage: "An error occurred while updating the team",
    });
  }
}

function blockedActiveSubscriptionDeleteError(
  force: boolean,
  subscriptionStatus: string | null | undefined
): ServiceResult<never> | null {
  if (force) {
    return null;
  }
  if (!subscriptionStatus) {
    return null;
  }
  if (!BLOCKED_TEAM_DELETE_SUBSCRIPTION_STATUSES.has(subscriptionStatus)) {
    return null;
  }
  return {
    ok: false,
    error: makeServiceError(
      409,
      ERROR_CODES.VALIDATION_ERROR,
      "Cannot delete team while subscription is active. Use force=true to override."
    ),
  };
}

export async function deleteTeamAsSuperAdmin(params: {
  requestUserId: number | null;
  teamId: number;
  payload?: unknown;
}): Promise<ServiceResult<{ teamId: number }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  const parsed = parseAdminTeamDeletePayload(params.payload);
  if (!parsed.ok) {
    return parsed;
  }

  const existingTeam = await getTeamWithStats(params.teamId);
  if (!existingTeam) {
    return teamNotFoundResult();
  }

  const blocked = blockedActiveSubscriptionDeleteError(
    parsed.data.force,
    existingTeam.stripeSubscriptionStatus
  );
  if (blocked) {
    return blocked;
  }

  try {
    const deleted = await deleteTeam(params.teamId);
    if (!deleted) {
      return {
        ok: false,
        error: internalServiceError("Failed to delete team"),
      };
    }

    console.info("[AUDIT] super_admin_delete_team", {
      requestUserId: params.requestUserId,
      teamId: params.teamId,
      forced: parsed.data.force,
      subscriptionStatus: existingTeam.stripeSubscriptionStatus ?? null,
      at: new Date().toISOString(),
    });

    return { ok: true, data: { teamId: params.teamId } };
  } catch (error) {
    return catchInternalError(
      error,
      "Error deleting team as super admin:",
      "An error occurred while deleting the team"
    );
  }
}

function skippedCampaign(
  teamId: number,
  teamName: string,
  email: string | null,
  reason: string
): CampaignDelivery {
  return {
    kind: "skipped",
    value: { teamId, teamName, email, reason },
  };
}

function evaluateCampaignRecipient(
  teamId: number,
  team: AdminTeamRecord | undefined
):
  | CampaignDelivery
  | { kind: "ready"; team: AdminTeamRecord & { ownerEmail: string } } {
  if (!team) {
    return skippedCampaign(teamId, `Team #${teamId}`, null, "Cliente nao encontrado");
  }
  if (!isNonSubscriberStatus(team.stripeSubscriptionStatus)) {
    return skippedCampaign(
      team.id,
      team.name,
      team.ownerEmail,
      "Cliente possui assinatura ativa ou em cobranca"
    );
  }
  if (!team.ownerEmail) {
    return skippedCampaign(team.id, team.name, null, "Cliente sem email cadastrado");
  }
  return { kind: "ready", team: { ...team, ownerEmail: team.ownerEmail } };
}

function recordCampaignDelivery(
  delivery: CampaignDelivery,
  sent: CampaignSent[],
  skipped: CampaignSkipped[]
): void {
  if (delivery.kind === "sent") {
    sent.push(delivery.value);
    return;
  }
  skipped.push(delivery.value);
}

async function sendCampaignToTeam(params: {
  team: AdminTeamRecord & { ownerEmail: string };
  apiKey: string;
  from: string;
  subject: string;
  message: string;
  ctaUrl?: string;
  ctaLabel?: string;
}): Promise<CampaignDelivery> {
  try {
    const emailId = await sendResendEmail({
      apiKey: params.apiKey,
      from: params.from,
      to: params.team.ownerEmail,
      subject: params.subject,
      html: buildCampaignHtml({
        teamName: campaignDisplayName(params.team),
        message: params.message,
        ctaUrl: params.ctaUrl,
        ctaLabel: params.ctaLabel,
      }),
      text: campaignPlainText(params.message, params.ctaUrl, params.ctaLabel),
    });
    return {
      kind: "sent",
      value: {
        teamId: params.team.id,
        teamName: params.team.name,
        email: params.team.ownerEmail,
        emailId,
      },
    };
  } catch (error) {
    console.error("Failed to send Resend email for team", {
      teamId: params.team.id,
      error,
    });
    return skippedCampaign(
      params.team.id,
      params.team.name,
      params.team.ownerEmail,
      "Falha no envio via Resend"
    );
  }
}

async function dispatchCampaignEmails(params: {
  uniqueTeamIds: number[];
  teams: AdminTeamRecord[];
  apiKey: string;
  from: string;
  subject: string;
  message: string;
  ctaUrl?: string;
  ctaLabel?: string;
}): Promise<{ sent: CampaignSent[]; skipped: CampaignSkipped[] }> {
  const teamById = new Map(params.teams.map((team) => [team.id, team]));
  const sent: CampaignSent[] = [];
  const skipped: CampaignSkipped[] = [];

  for (const teamId of params.uniqueTeamIds) {
    const recipient = evaluateCampaignRecipient(teamId, teamById.get(teamId));
    if (recipient.kind !== "ready") {
      recordCampaignDelivery(recipient, sent, skipped);
      continue;
    }
    const delivery = await sendCampaignToTeam({
      team: recipient.team,
      apiKey: params.apiKey,
      from: params.from,
      subject: params.subject,
      message: params.message,
      ctaUrl: params.ctaUrl,
      ctaLabel: params.ctaLabel,
    });
    recordCampaignDelivery(delivery, sent, skipped);
  }

  return { sent, skipped };
}

export async function sendNonSubscriberCampaign(params: {
  requestUserId: number | null;
  teamIds: number[];
  subject: string;
  message: string;
  ctaUrl?: string;
  ctaLabel?: string;
}): Promise<
  ServiceResult<{
    requested: number;
    sent: CampaignSent[];
    skipped: CampaignSkipped[];
  }>
> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  const copy = requireCampaignCopy(params.subject, params.message);
  if (!copy.ok) {
    return copy;
  }

  const uniqueTeamIds = uniquePositiveTeamIds(params.teamIds);
  if (uniqueTeamIds.length === 0) {
    return failValidation("Select at least one team");
  }

  const resend = readResendEnv();
  if (!resend.ok) {
    return resend;
  }

  const ctaUrl = trimOptional(params.ctaUrl);
  const ctaLabel = trimOptional(params.ctaLabel);

  try {
    const { sent, skipped } = await dispatchCampaignEmails({
      uniqueTeamIds,
      teams: await getAdminTeamsByIds(uniqueTeamIds),
      apiKey: resend.data.apiKey,
      from: resend.data.from,
      subject: copy.data.subject,
      message: copy.data.message,
      ctaUrl,
      ctaLabel,
    });

    await insertAdminEmailCampaignLog({
      requestedByUserId: access.data.id,
      subject: copy.data.subject,
      message: copy.data.message,
      ctaUrl,
      ctaLabel,
      requestedCount: uniqueTeamIds.length,
      sentCount: sent.length,
      skippedCount: skipped.length,
    });

    console.info("[AUDIT] super_admin_send_non_subscriber_campaign", {
      requestUserId: access.data.id,
      requested: uniqueTeamIds.length,
      sent: sent.length,
      skipped: skipped.length,
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: {
        requested: uniqueTeamIds.length,
        sent,
        skipped,
      },
    };
  } catch (error) {
    console.error("Error preparing non-subscriber campaign:", error);
    return {
      ok: false,
      error: makeServiceError(
        502,
        ERROR_CODES.EMAIL_PROVIDER_ERROR,
        "Failed to send campaign via Resend"
      ),
    };
  }
}

export async function sendAdminClientEmail(params: {
  requestUserId: number | null;
  teamId: number;
  subject: string;
  message: string;
}): Promise<ServiceResult<{ teamId: number; email: string; emailId: string; lastEmailSentAt: string }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  const teamId = requirePositiveTeamId(params.teamId);
  if (!teamId.ok) {
    return teamId;
  }

  const copy = requireCampaignCopy(params.subject, params.message);
  if (!copy.ok) {
    return copy;
  }

  const resend = readResendEnv();
  if (!resend.ok) {
    return resend;
  }

  const teamResult = await requireAdminTeamById(params.teamId);
  if (!teamResult.ok) {
    return teamResult;
  }

  const ownerEmail = requireTeamOwnerEmail(teamResult.data.ownerEmail);
  if (!ownerEmail.ok) {
    return ownerEmail;
  }

  try {
    const emailId = await sendResendEmail({
      apiKey: resend.data.apiKey,
      from: resend.data.from,
      to: ownerEmail.data,
      subject: copy.data.subject,
      html: buildCampaignHtml({
        teamName: campaignDisplayName(teamResult.data),
        message: copy.data.message,
      }),
      text: copy.data.message,
    });

    const lastEmailSentAt = await markAdminTeamEmailSent({
      teamId: teamResult.data.id,
      updatedByUserId: access.data.id,
    });

    console.info("[AUDIT] super_admin_send_client_email", {
      requestUserId: access.data.id,
      teamId: teamResult.data.id,
      email: ownerEmail.data,
      emailId,
      at: lastEmailSentAt.toISOString(),
    });

    return {
      ok: true,
      data: {
        teamId: teamResult.data.id,
        email: ownerEmail.data,
        emailId,
        lastEmailSentAt: lastEmailSentAt.toISOString(),
      },
    };
  } catch (error) {
    console.error("Error sending admin client email:", error);
    return { ok: false, error: mapAdminEmailProviderError(error) };
  }
}

export async function updateAdminTeamNote(params: {
  requestUserId: number | null;
  teamId: number;
  note: string | null;
}): Promise<ServiceResult<{ teamId: number; note: string | null }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  if (!Number.isInteger(params.teamId) || params.teamId < 1) {
    return { ok: false, error: validationServiceError("Valid teamId is required") };
  }

  const teams = await getAdminTeamsByIds([params.teamId]);
  if (teams.length === 0) {
    return {
      ok: false,
      error: makeServiceError(404, ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  const normalizedNote = params.note?.trim() || null;

  try {
    await upsertAdminTeamNote({
      teamId: params.teamId,
      note: normalizedNote,
      updatedByUserId: access.data.id,
    });

    console.info("[AUDIT] super_admin_update_team_note", {
      requestUserId: access.data.id,
      teamId: params.teamId,
      hasNote: !!normalizedNote,
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: {
        teamId: params.teamId,
        note: normalizedNote,
      },
    };
  } catch (error) {
    console.error("Error updating admin team note:", error);
    return {
      ok: false,
      error: internalServiceError("An error occurred while updating the admin note"),
    };
  }
}

export async function updateAdminTeamPipelineStatus(params: {
  requestUserId: number | null;
  teamId: number;
  status: string;
}): Promise<ServiceResult<{ teamId: number; status: AdminPipelineStatus }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  if (!Number.isInteger(params.teamId) || params.teamId < 1) {
    return { ok: false, error: validationServiceError("Valid teamId is required") };
  }

  if (!ADMIN_PIPELINE_STATUSES.includes(params.status as AdminPipelineStatus)) {
    return { ok: false, error: validationServiceError("Valid admin pipeline status is required") };
  }

  const teams = await getAdminTeamsByIds([params.teamId]);
  if (teams.length === 0) {
    return {
      ok: false,
      error: makeServiceError(404, ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  const normalizedStatus = params.status as AdminPipelineStatus;

  try {
    await upsertAdminTeamPipelineStatus({
      teamId: params.teamId,
      status: normalizedStatus,
      updatedByUserId: access.data.id,
    });

    console.info("[AUDIT] super_admin_update_team_pipeline_status", {
      requestUserId: access.data.id,
      teamId: params.teamId,
      status: normalizedStatus,
      at: new Date().toISOString(),
    });

    return {
      ok: true,
      data: {
        teamId: params.teamId,
        status: normalizedStatus,
      },
    };
  } catch (error) {
    console.error("Error updating admin team pipeline status:", error);
    return {
      ok: false,
      error: internalServiceError("An error occurred while updating the admin pipeline status"),
    };
  }
}

export async function markAdminClientEmailSent(params: {
  requestUserId: number | null;
  teamId: number;
}): Promise<ServiceResult<{ teamId: number; lastEmailSentAt: string }>> {
  const access = await ensureSuperAdminAccess(params.requestUserId);
  if (!access.ok) {
    return access;
  }

  if (!Number.isInteger(params.teamId) || params.teamId < 1) {
    return { ok: false, error: validationServiceError("Valid teamId is required") };
  }

  const teams = await getAdminTeamsByIds([params.teamId]);
  if (teams.length === 0) {
    return {
      ok: false,
      error: makeServiceError(404, ERROR_CODES.TEAM_NOT_FOUND, "Team not found"),
    };
  }

  try {
    const lastEmailSentAt = await markAdminTeamEmailSent({
      teamId: params.teamId,
      updatedByUserId: access.data.id,
    });

    console.info("[AUDIT] super_admin_mark_client_email_sent", {
      requestUserId: access.data.id,
      teamId: params.teamId,
      at: lastEmailSentAt.toISOString(),
    });

    return {
      ok: true,
      data: {
        teamId: params.teamId,
        lastEmailSentAt: lastEmailSentAt.toISOString(),
      },
    };
  } catch (error) {
    console.error("Error marking admin client email sent:", error);
    return {
      ok: false,
      error: internalServiceError("An error occurred while marking admin client email sent"),
    };
  }
}
