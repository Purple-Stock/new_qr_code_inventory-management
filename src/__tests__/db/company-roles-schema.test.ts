import { describe, expect, it, beforeEach, afterAll } from "vitest";
import { faker } from "@faker-js/faker";
import { eq } from "drizzle-orm";
import { getTestDb, cleanupTestDb, clearTestDb } from "../helpers/test-db";
import {
  companies,
  companyRoles,
  teamMembers,
  teams,
  users,
  type TeamMemberRole,
} from "@/db/schema";

const { db, drizzle } = getTestDb();

async function seedCompanyWithTeam() {
  const [user] = await drizzle
    .insert(users)
    .values({
      email: faker.internet.email().toLowerCase(),
      passwordHash: "hash",
      role: "admin",
    })
    .returning();
  const slug = faker.helpers.slugify(faker.company.name()).toLowerCase();
  const [company] = await drizzle
    .insert(companies)
    .values({ name: faker.company.name(), slug })
    .returning();
  const [team] = await drizzle
    .insert(teams)
    .values({
      name: faker.commerce.department(),
      userId: user.id,
      companyId: company.id,
    })
    .returning();
  return { user, company, team };
}

describe("company_roles schema", () => {
  beforeEach(async () => {
    await db.execute("PRAGMA foreign_keys = ON");
    await clearTestDb();
  });
  afterAll(() => cleanupTestDb());

  it("inserts a company role and a custom team member", async () => {
    const { user, company, team } = await seedCompanyWithTeam();
    const [role] = await drizzle
      .insert(companyRoles)
      .values({
        companyId: company.id,
        name: "Baixa no QR",
        permissionsJson: JSON.stringify(["stock:out"]),
        qrOnly: true,
      })
      .returning();

    const [member] = await drizzle
      .insert(teamMembers)
      .values({
        teamId: team.id,
        userId: user.id,
        role: "custom",
        status: "active",
        customRoleId: role.id,
        permissionOverridesJson: null,
      })
      .returning();

    expect(role.qrOnly).toBe(true);
    expect(JSON.parse(role.permissionsJson)).toEqual(["stock:out"]);
    expect(member.role).toBe("custom");
    expect(member.customRoleId).toBe(role.id);
  });

  it("rejects a duplicate role name in the same company", async () => {
    const { company } = await seedCompanyWithTeam();

    await drizzle.insert(companyRoles).values({
      companyId: company.id,
      name: "Baixa no QR",
      permissionsJson: JSON.stringify(["stock:out"]),
      qrOnly: true,
    });

    await expect(
      drizzle.insert(companyRoles).values({
        companyId: company.id,
        name: "Baixa no QR",
        permissionsJson: JSON.stringify(["stock:in"]),
        qrOnly: false,
      })
    ).rejects.toThrow();
  });

  it("still inserts an operator team member", async () => {
    const { user, team } = await seedCompanyWithTeam();

    const [member] = await drizzle
      .insert(teamMembers)
      .values({
        teamId: team.id,
        userId: user.id,
        role: "operator",
        status: "active",
      })
      .returning();

    expect(member.role).toBe("operator");
    expect(member.customRoleId).toBeNull();
    expect(member.permissionOverridesJson).toBeNull();
  });

  it("rejects a customRoleId that does not exist", async () => {
    const { user, team } = await seedCompanyWithTeam();

    await expect(
      drizzle.insert(teamMembers).values({
        teamId: team.id,
        userId: user.id,
        role: "custom",
        status: "active",
        customRoleId: 999_999,
      })
    ).rejects.toThrow();
  });

  it("rejects deleting a company role that is still assigned", async () => {
    const { user, company, team } = await seedCompanyWithTeam();
    const [role] = await drizzle
      .insert(companyRoles)
      .values({
        companyId: company.id,
        name: "Baixa no QR",
        permissionsJson: JSON.stringify(["stock:out"]),
        qrOnly: true,
      })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: user.id,
      role: "custom",
      status: "active",
      customRoleId: role.id,
    });

    await expect(
      drizzle.delete(companyRoles).where(eq(companyRoles.id, role.id))
    ).rejects.toThrow();

    const remaining = await drizzle
      .select()
      .from(companyRoles)
      .where(eq(companyRoles.id, role.id));
    expect(remaining).toHaveLength(1);
  });

  it("rejects junk team member roles", async () => {
    const { user, team } = await seedCompanyWithTeam();

    await expect(
      drizzle.insert(teamMembers).values({
        teamId: team.id,
        userId: user.id,
        role: "nope" as TeamMemberRole,
        status: "active",
      })
    ).rejects.toThrow();
  });
});
