import { findUserById } from "@/lib/db/users";
import { isSuperAdminUser } from "@/lib/db/super-admin";
import { ERROR_CODES } from "@/lib/errors";
import { makeServiceError } from "@/lib/services/errors";
import type { ServiceResult } from "@/lib/services/types";
import type { User } from "@/db/schema";

export function isEmailInSuperAdminAllowlist(email: string): boolean {
  const raw = process.env.SUPER_ADMIN_EMAILS?.trim();
  if (!raw) return false;
  const set = new Set(
    raw
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0)
  );
  return set.has(email.trim().toLowerCase());
}

export async function userHasSuperAdminAccess(user: {
  id: number;
  email: string;
  role: string;
}): Promise<boolean> {
  return (
    user.role === "super_admin" ||
    (await isSuperAdminUser(user.id)) ||
    isEmailInSuperAdminAllowlist(user.email)
  );
}

export async function ensureSuperAdminAccess(
  requestUserId: number | null
): Promise<ServiceResult<User>> {
  if (!requestUserId) {
    return {
      ok: false,
      error: makeServiceError(
        401,
        ERROR_CODES.USER_NOT_AUTHENTICATED,
        "User not authenticated"
      ),
    };
  }

  const requestUser = await findUserById(requestUserId);
  if (!requestUser) {
    return {
      ok: false,
      error: makeServiceError(
        401,
        ERROR_CODES.USER_NOT_AUTHENTICATED,
        "User not authenticated"
      ),
    };
  }

  if (!(await userHasSuperAdminAccess(requestUser))) {
    return {
      ok: false,
      error: makeServiceError(
        403,
        ERROR_CODES.INSUFFICIENT_PERMISSIONS,
        "Super admin access required"
      ),
    };
  }

  return { ok: true, data: requestUser };
}
