import { sqlite } from "@/db/client";
import { companyRoles, teamMembers } from "@/db/schema";
import type { CompanyRole } from "@/db/schema";
import { isForeignKeyConstraintError } from "@/lib/error-utils";
import { and, count, eq, ne } from "drizzle-orm";

type TransactionExecutor = Parameters<typeof sqlite.transaction>[0] extends (
  tx: infer T
) => Promise<unknown>
  ? T
  : typeof sqlite;

export class CompanyRoleInUseError extends Error {
  constructor() {
    super("Company role is in use");
    this.name = "CompanyRoleInUseError";
  }
}

/**
 * Find a company role by id
 */
export async function findCompanyRoleById(
  id: number
): Promise<CompanyRole | null> {
  const [role] = await sqlite
    .select()
    .from(companyRoles)
    .where(eq(companyRoles.id, id))
    .limit(1);

  return role ?? null;
}

/**
 * List company roles for a company
 */
export async function listCompanyRoles(
  companyId: number
): Promise<CompanyRole[]> {
  return sqlite
    .select()
    .from(companyRoles)
    .where(eq(companyRoles.companyId, companyId));
}

/**
 * Insert a company role
 */
export async function insertCompanyRole(data: {
  companyId: number;
  name: string;
  permissionsJson: string;
  qrOnly: boolean;
}): Promise<CompanyRole> {
  const [role] = await sqlite
    .insert(companyRoles)
    .values({
      companyId: data.companyId,
      name: data.name,
      permissionsJson: data.permissionsJson,
      qrOnly: data.qrOnly,
    })
    .returning();

  return role;
}

/**
 * Update a company role
 */
export async function updateCompanyRole(
  roleId: number,
  data: {
    name: string;
    permissionsJson: string;
    qrOnly: boolean;
  }
): Promise<CompanyRole | null> {
  const [role] = await sqlite
    .update(companyRoles)
    .set({
      name: data.name,
      permissionsJson: data.permissionsJson,
      qrOnly: data.qrOnly,
      updatedAt: new Date(),
    })
    .where(eq(companyRoles.id, roleId))
    .returning();

  return role ?? null;
}

async function countActiveAssignments(
  tx: TransactionExecutor,
  roleId: number
): Promise<number> {
  const [row] = await tx
    .select({ count: count() })
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.customRoleId, roleId),
        eq(teamMembers.status, "active")
      )
    );
  return row?.count ?? 0;
}

async function detachInactiveAssignments(
  tx: TransactionExecutor,
  roleId: number
): Promise<void> {
  await tx
    .update(teamMembers)
    .set({
      role: "viewer",
      customRoleId: null,
      permissionOverridesJson: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(teamMembers.customRoleId, roleId),
        ne(teamMembers.status, "active")
      )
    );
}

function rethrowCompanyRoleDeleteError(error: unknown): never {
  if (error instanceof CompanyRoleInUseError) throw error;
  if (isForeignKeyConstraintError(error)) {
    throw new CompanyRoleInUseError();
  }
  throw error;
}

/**
 * Count, detach inactive, and delete in one transaction so a concurrent
 * active assignment cannot leave detached viewers after a failed DELETE.
 */
export async function deleteCompanyRoleIfUnused(roleId: number): Promise<void> {
  try {
    await sqlite.transaction(async (tx) => {
      const inUse = await countActiveAssignments(tx, roleId);
      if (inUse > 0) {
        throw new CompanyRoleInUseError();
      }
      await detachInactiveAssignments(tx, roleId);
      await tx.delete(companyRoles).where(eq(companyRoles.id, roleId));
    });
  } catch (error: unknown) {
    rethrowCompanyRoleDeleteError(error);
  }
}
