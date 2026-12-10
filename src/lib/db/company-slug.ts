import { sqlite } from "@/db/client";
import { companies } from "@/db/schema";
import { eq } from "drizzle-orm";

export type CompanySlugTx = Parameters<
  Parameters<typeof sqlite.transaction>[0]
>[0];

export function slugifyCompanyName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export async function buildUniqueCompanySlug(
  tx: CompanySlugTx,
  companyName: string
): Promise<string> {
  const baseSlug = slugifyCompanyName(companyName) || "company";

  for (let suffix = 0; suffix < 1000; suffix += 1) {
    const candidate = suffix === 0 ? baseSlug : `${baseSlug}-${suffix}`;
    const [existing] = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.slug, candidate))
      .limit(1);

    if (!existing) {
      return candidate;
    }
  }

  return `${baseSlug}-${Date.now()}`;
}
