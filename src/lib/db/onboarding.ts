import { sqlite } from "@/db/client";
import { companies, companyMembers, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth";
import { buildUniqueCompanySlug } from "@/lib/db/company-slug";

export async function onboardCompanyOwner(data: {
  email: string;
  password: string;
  companyName: string;
  phone?: string | null;
}) {
  const passwordHash = await hashPassword(data.password);

  return sqlite.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email: data.email,
        passwordHash,
        role: "admin",
        phone: data.phone ?? null,
      })
      .returning();

    const slug = await buildUniqueCompanySlug(tx, data.companyName);

    const [company] = await tx
      .insert(companies)
      .values({
        name: data.companyName,
        slug,
      })
      .returning();

    await tx.insert(companyMembers).values({
      companyId: company.id,
      userId: user.id,
      role: "owner",
      status: "active",
    });

    return { user, company };
  });
}

