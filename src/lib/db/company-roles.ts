import { sqlite } from "@/db/client";
import { companyRoles, teamMembers } from "@/db/schema";
import type { CompanyRole } from "@/db/schema";
import { and, count, eq, ne } from "drizzle-orm";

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

/**
 * Delete a company role by id
 */
export async function deleteCompanyRole(roleId: number): Promise<void> {
  await sqlite.delete(companyRoles).where(eq(companyRoles.id, roleId));
}

/**
 * Count active team members assigned to a company role
 */
export async function countMembersUsingCompanyRole(
  roleId: number
): Promise<number> {
  const [row] = await sqlite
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

/**
 * Detach inactive members from a company role so FK does not block delete.
 * Fail-closed to factory viewer: role=custom ⇔ custom_role_id IS NOT NULL.
 */
export async function detachInactiveCompanyRoleAssignments(
  roleId: number
): Promise<void> {
  await sqlite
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
