import { describe, expect, it, beforeEach, afterAll } from "vitest";
import { faker } from "@faker-js/faker";
import { getTestDb, cleanupTestDb, clearTestDb } from "../helpers/test-db";
import { companies, companyRoles, teamMembers, teams, users } from "@/db/schema";

const { drizzle } = getTestDb();

describe("company_roles schema", () => {
  beforeEach(async () => {
    await clearTestDb();
  });
  afterAll(() => cleanupTestDb());

  it("inserts a company role and a custom team member", async () => {
    const [user] = await drizzle
      .insert(users)
      .values({
        email: faker.internet.email().toLowerCase(),
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({ name: faker.company.name(), slug: faker.helpers.slugify(faker.company.name()).toLowerCase() })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: faker.commerce.department(), userId: user.id, companyId: company.id })
      .returning();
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
      permissionOverridesJson: null,
    });

    expect(role.qrOnly).toBe(true);
    expect(JSON.parse(role.permissionsJson)).toEqual(["stock:out"]);
  });

  it("rejects a duplicate role name in the same company", async () => {
    const [user] = await drizzle
      .insert(users)
      .values({
        email: faker.internet.email().toLowerCase(),
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({
        name: faker.company.name(),
        slug: faker.helpers.slugify(faker.company.name()).toLowerCase(),
      })
      .returning();
    await drizzle.insert(teams).values({
      name: faker.commerce.department(),
      userId: user.id,
      companyId: company.id,
    });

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
    const [user] = await drizzle
      .insert(users)
      .values({
        email: faker.internet.email().toLowerCase(),
        passwordHash: "hash",
        role: "admin",
      })
      .returning();
    const [company] = await drizzle
      .insert(companies)
      .values({
        name: faker.company.name(),
        slug: faker.helpers.slugify(faker.company.name()).toLowerCase(),
      })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: faker.commerce.department(), userId: user.id, companyId: company.id })
      .returning();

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
});
