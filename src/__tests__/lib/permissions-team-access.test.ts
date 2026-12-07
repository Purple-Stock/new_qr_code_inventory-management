import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { faker } from "@faker-js/faker";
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

vi.doMock("@/db/client", () => ({
  sqlite: drizzle,
}));

import {
  authorizeTeamAccess,
  authorizeTeamPermission,
} from "@/lib/permissions";

async function seedCompanyTeam() {
  const [user] = await drizzle
    .insert(users)
    .values({
      email: faker.internet.email().toLowerCase(),
      passwordHash: "hash",
      role: "admin",
    })
    .returning();
  const slug = `${faker.helpers.slugify(faker.company.name()).toLowerCase()}-${faker.string.alphanumeric(6).toLowerCase()}`;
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

async function insertCustomQrOutMember() {
  const seeded = await seedCompanyTeam();
  const [role] = await drizzle
    .insert(companyRoles)
    .values({
      companyId: seeded.company.id,
      name: "Baixa no QR",
      permissionsJson: JSON.stringify(["stock:out"]),
      qrOnly: true,
    })
    .returning();
  await drizzle.insert(teamMembers).values({
    teamId: seeded.team.id,
    userId: seeded.user.id,
    role: "custom",
    status: "active",
    customRoleId: role.id,
    permissionOverridesJson: null,
  });
  return seeded;
}

async function insertMember(
  role: Exclude<TeamMemberRole, "custom">,
  permissionOverridesJson: string | null = null
) {
  const seeded = await seedCompanyTeam();
  await drizzle.insert(teamMembers).values({
    teamId: seeded.team.id,
    userId: seeded.user.id,
    role,
    status: "active",
    permissionOverridesJson,
  });
  return seeded;
}

describe("authorizeTeamPermission with effective access", () => {
  beforeEach(async () => {
    await db.execute("PRAGMA foreign_keys = ON");
    await clearTestDb();
  });

  afterAll(() => cleanupTestDb());

  it("allows stock:out and denies stock:in for a custom QR-out role", async () => {
    const { user, team } = await insertCustomQrOutMember();

    const allowed = await authorizeTeamPermission({
      permission: "stock:out",
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(allowed.ok).toBe(true);

    const denied = await authorizeTeamPermission({
      permission: "stock:in",
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);
  });

  it("revokes operator stock:in via permission overrides", async () => {
    const { user, team } = await insertMember(
      "operator",
      JSON.stringify({ "stock:in": false })
    );

    const allowed = await authorizeTeamPermission({
      permission: "stock:out",
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(allowed.ok).toBe(true);

    const denied = await authorizeTeamPermission({
      permission: "stock:in",
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);
  });

  it("gives factory admin item:write and team:update", async () => {
    const { user, team } = await insertMember("admin");

    const itemWrite = await authorizeTeamPermission({
      permission: "item:write",
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(itemWrite.ok).toBe(true);

    const teamUpdate = await authorizeTeamPermission({
      permission: "team:update",
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(teamUpdate.ok).toBe(true);
  });

  it("denies viewer stock:out", async () => {
    const { user, team } = await insertMember("viewer");

    const denied = await authorizeTeamPermission({
      permission: "stock:out",
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);
  });

  it("returns teamRole and access from authorizeTeamAccess", async () => {
    const { user, team } = await insertCustomQrOutMember();

    const result = await authorizeTeamAccess({
      teamId: team.id,
      requestUserId: user.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.teamRole).toBe("custom");
    expect(result.access.qrOnly).toBe(true);
    expect(result.access.permissions).toEqual(["stock:out"]);
  });
});
