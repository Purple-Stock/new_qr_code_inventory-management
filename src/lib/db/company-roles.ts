import { sqlite } from "@/db/client";
import { companyRoles } from "@/db/schema";
import { eq } from "drizzle-orm";

/**
 * Find a company role by id
 */
export async function findCompanyRoleById(id: number) {
  const [role] = await sqlite
    .select()
    .from(companyRoles)
    .where(eq(companyRoles.id, id))
    .limit(1);

  return role ?? null;
}
