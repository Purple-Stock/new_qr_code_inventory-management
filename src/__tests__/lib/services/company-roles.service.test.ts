import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { faker } from "@faker-js/faker";
import { and, eq } from "drizzle-orm";
import { ERROR_CODES } from "@/lib/errors";
import { getTestDb, cleanupTestDb, clearTestDb } from "../../helpers/test-db";
import {
  companies,
  companyRoles,
  teamMembers,
  teams,
  users,
} from "@/db/schema";
import { authorizeTeamPermission } from "@/lib/permissions";
import {
  createCompanyRoleForTeam,
  deleteCompanyRoleForTeam,
  listCompanyRolesForTeam,
  updateCompanyRoleForTeam,
} from "@/lib/services/company-roles";

const { db, drizzle } = getTestDb();

vi.doMock("@/db/client", () => ({
  sqlite: drizzle,
}));

function uniqueSlug() {
  return `${faker.helpers.slugify(faker.company.name()).toLowerCase()}-${faker.string.alphanumeric(6).toLowerCase()}`;
}

function qrOutPayload(name = "Baixa no QR") {
  return {
    name,
    permissions: ["stock:out"],
    qrOnly: true,
  };
}

async function insertUser() {
  const [user] = await drizzle
    .insert(users)
    .values({
      email: faker.internet.email().toLowerCase(),
      passwordHash: "hash",
      role: "admin",
    })
    .returning();
  return user;
}

async function insertCompany() {
  const [company] = await drizzle
    .insert(companies)
    .values({ name: faker.company.name(), slug: uniqueSlug() })
    .returning();
  return company;
}

async function insertTeam(userId: number, companyId: number | null) {
  const [team] = await drizzle
    .insert(teams)
    .values({
      name: faker.commerce.department(),
      userId,
      companyId,
    })
    .returning();
  return team;
}

async function addMember(params: {
  teamId: number;
  userId: number;
  role: "admin" | "operator" | "viewer" | "custom";
  status?: "active" | "invited" | "suspended";
  customRoleId?: number | null;
}) {
  await drizzle.insert(teamMembers).values({
    teamId: params.teamId,
    userId: params.userId,
    role: params.role,
    status: params.status ?? "active",
    customRoleId: params.customRoleId ?? null,
  });
}

async function seedCompanyAdmin() {
  const admin = await insertUser();
  const company = await insertCompany();
  const team = await insertTeam(admin.id, company.id);
  await addMember({ teamId: team.id, userId: admin.id, role: "admin" });
  return { admin, company, team };
}

describe("company-roles service", () => {
  beforeEach(async () => {
    await db.execute("PRAGMA foreign_keys = ON");
    await clearTestDb();
  });

  afterAll(() => {
    cleanupTestDb();
  });

  it("creates a company role and lists it for a team with companyId", async () => {
    const { admin, company, team } = await seedCompanyAdmin();
    const payload = qrOutPayload();

    const created = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload,
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.role.companyId).toBe(company.id);
    expect(created.data.role.name).toBe(payload.name);
    expect(created.data.role.permissions).toEqual(payload.permissions);
    expect(created.data.role.qrOnly).toBe(true);

    const [row] = await drizzle
      .select()
      .from(companyRoles)
      .where(eq(companyRoles.id, created.data.role.id))
      .limit(1);
    expect(row).toBeDefined();
    expect(JSON.parse(row.permissionsJson)).toEqual(["stock:out"]);

    const listed = await listCompanyRolesForTeam({
      teamId: team.id,
      requestUserId: admin.id,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.data.roles).toHaveLength(1);
    expect(listed.data.roles[0]).toMatchObject({
      id: created.data.role.id,
      companyId: company.id,
      name: payload.name,
      permissions: payload.permissions,
      qrOnly: true,
    });
  });

  it("returns 409 COMPANY_ROLE_NAME_TAKEN for a duplicate name on the same company", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const payload = qrOutPayload();

    const first = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload,
    });
    expect(first.ok).toBe(true);

    const duplicate = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload,
    });
    expect(duplicate.ok).toBe(false);
    if (duplicate.ok) return;
    expect(duplicate.error.status).toBe(409);
    expect(duplicate.error.errorCode).toBe(ERROR_CODES.COMPANY_ROLE_NAME_TAKEN);
  });

  it("returns 400 VALIDATION_ERROR when qrOnly is true without stock:out", async () => {
    const { admin, team } = await seedCompanyAdmin();

    const result = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload: {
        name: "Patio",
        permissions: ["item:write"],
        qrOnly: true,
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it("returns 400 COMPANY_REQUIRED when the team has no company", async () => {
    const admin = await insertUser();
    const team = await insertTeam(admin.id, null);
    await addMember({ teamId: team.id, userId: admin.id, role: "admin" });

    const result = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload: qrOutPayload(),
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.COMPANY_REQUIRED);
  });

  it("flips authorizeTeamPermission when the locked mold is patched", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const member = await insertUser();
    const name = `Patio ${faker.string.alphanumeric(6)}`;

    const created = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload: qrOutPayload(name),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await addMember({
      teamId: team.id,
      userId: member.id,
      role: "custom",
      customRoleId: created.data.role.id,
    });

    const denied = await authorizeTeamPermission({
      permission: "stock:in",
      teamId: team.id,
      requestUserId: member.id,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);

    const updated = await updateCompanyRoleForTeam({
      teamId: team.id,
      roleId: created.data.role.id,
      requestUserId: admin.id,
      payload: {
        name,
        permissions: ["stock:out", "stock:in"],
        qrOnly: true,
      },
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.data.role.permissions).toEqual(["stock:out", "stock:in"]);

    const allowed = await authorizeTeamPermission({
      permission: "stock:in",
      teamId: team.id,
      requestUserId: member.id,
    });
    expect(allowed.ok).toBe(true);
  });

  it("returns 409 COMPANY_ROLE_IN_USE when an active member is assigned", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const member = await insertUser();

    const created = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload: qrOutPayload(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await addMember({
      teamId: team.id,
      userId: member.id,
      role: "custom",
      customRoleId: created.data.role.id,
    });

    const result = await deleteCompanyRoleForTeam({
      teamId: team.id,
      roleId: created.data.role.id,
      requestUserId: admin.id,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(409);
    expect(result.error.errorCode).toBe(ERROR_CODES.COMPANY_ROLE_IN_USE);

    const listed = await listCompanyRolesForTeam({
      teamId: team.id,
      requestUserId: admin.id,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.data.roles).toHaveLength(1);
  });

  it("deletes a role used only by a suspended member", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const member = await insertUser();

    const created = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload: qrOutPayload(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await addMember({
      teamId: team.id,
      userId: member.id,
      role: "custom",
      status: "suspended",
      customRoleId: created.data.role.id,
    });

    const result = await deleteCompanyRoleForTeam({
      teamId: team.id,
      roleId: created.data.role.id,
      requestUserId: admin.id,
    });
    expect(result.ok).toBe(true);

    const listed = await listCompanyRolesForTeam({
      teamId: team.id,
      requestUserId: admin.id,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.data.roles).toHaveLength(0);

    const [detached] = await drizzle
      .select()
      .from(teamMembers)
      .where(
        and(
          eq(teamMembers.teamId, team.id),
          eq(teamMembers.userId, member.id)
        )
      )
      .limit(1);
    expect(detached).toBeDefined();
    expect(detached.customRoleId).toBeNull();
    expect(detached.role).toBe("viewer");
    expect(detached.permissionOverridesJson).toBeNull();
  });

  it("returns 403 when a viewer tries to create or list company roles", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const viewer = await insertUser();
    await addMember({ teamId: team.id, userId: viewer.id, role: "viewer" });

    const created = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: viewer.id,
      payload: qrOutPayload(),
    });
    expect(created.ok).toBe(false);
    if (created.ok) return;
    expect(created.error.status).toBe(403);
    expect(created.error.errorCode).toBe(ERROR_CODES.INSUFFICIENT_PERMISSIONS);

    const listed = await listCompanyRolesForTeam({
      teamId: team.id,
      requestUserId: viewer.id,
    });
    expect(listed.ok).toBe(false);
    if (listed.ok) return;
    expect(listed.error.status).toBe(403);
    expect(listed.error.errorCode).toBe(ERROR_CODES.INSUFFICIENT_PERMISSIONS);

    const adminList = await listCompanyRolesForTeam({
      teamId: team.id,
      requestUserId: admin.id,
    });
    expect(adminList.ok).toBe(true);
    if (!adminList.ok) return;
    expect(adminList.data.roles).toHaveLength(0);
  });

  it("allows the same role name on two companies", async () => {
    const first = await seedCompanyAdmin();
    const second = await seedCompanyAdmin();
    const payload = qrOutPayload("Patio");

    const createdFirst = await createCompanyRoleForTeam({
      teamId: first.team.id,
      requestUserId: first.admin.id,
      payload,
    });
    const createdSecond = await createCompanyRoleForTeam({
      teamId: second.team.id,
      requestUserId: second.admin.id,
      payload,
    });

    expect(createdFirst.ok).toBe(true);
    expect(createdSecond.ok).toBe(true);
    if (!createdFirst.ok || !createdSecond.ok) return;
    expect(createdFirst.data.role.companyId).not.toBe(
      createdSecond.data.role.companyId
    );
  });

  it("returns 404 COMPANY_ROLE_NOT_FOUND when updating or deleting another company's role", async () => {
    const owner = await seedCompanyAdmin();
    const other = await seedCompanyAdmin();

    const created = await createCompanyRoleForTeam({
      teamId: owner.team.id,
      requestUserId: owner.admin.id,
      payload: qrOutPayload(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const updated = await updateCompanyRoleForTeam({
      teamId: other.team.id,
      roleId: created.data.role.id,
      requestUserId: other.admin.id,
      payload: qrOutPayload("Renamed"),
    });
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.error.status).toBe(404);
    expect(updated.error.errorCode).toBe(ERROR_CODES.COMPANY_ROLE_NOT_FOUND);

    const removed = await deleteCompanyRoleForTeam({
      teamId: other.team.id,
      roleId: created.data.role.id,
      requestUserId: other.admin.id,
    });
    expect(removed.ok).toBe(false);
    if (removed.ok) return;
    expect(removed.error.status).toBe(404);
    expect(removed.error.errorCode).toBe(ERROR_CODES.COMPANY_ROLE_NOT_FOUND);
  });

  it("strips team:update and team:delete from stored permissions", async () => {
    const { admin, team } = await seedCompanyAdmin();

    const created = await createCompanyRoleForTeam({
      teamId: team.id,
      requestUserId: admin.id,
      payload: {
        name: "Patio",
        permissions: ["stock:out", "team:update", "team:delete"],
        qrOnly: true,
      },
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.role.permissions).toEqual(["stock:out"]);
    expect(created.data.role.permissions).not.toContain("team:update");
    expect(created.data.role.permissions).not.toContain("team:delete");
  });
});
