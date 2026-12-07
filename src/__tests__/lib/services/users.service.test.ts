import { vi } from "vitest";
import { eq } from "drizzle-orm";
import { ERROR_CODES } from "@/lib/errors";
import { getTestDb, cleanupTestDb, clearTestDb } from "../../helpers/test-db";
import {
  companies,
  companyRoles,
  teamMembers,
  teams,
  users,
} from "@/db/schema";
import { createUser } from "@/lib/db/users";
import { faker } from "@faker-js/faker";
import { OPERATOR_TEAM_PERMISSIONS } from "@/lib/team-permissions";

const { db, drizzle } = getTestDb();

const { notifyNewUserRegisteredMock } = vi.hoisted(() => ({
  notifyNewUserRegisteredMock: vi.fn(),
}));

vi.mock("@/lib/services/new-user-alert", () => ({
  notifyNewUserRegistered: (...args: unknown[]) =>
    notifyNewUserRegisteredMock(...args),
}));

vi.doMock("@/db/client", () => ({
  sqlite: drizzle,
}));

import {
  createOrAttachTeamMember,
  getTeamUsersForManagement,
  removeManagedTeamMember,
  updateOwnPassword,
  updateManagedTeamMember,
} from "@/lib/services/users";

function uniqueSlug() {
  return `${faker.helpers.slugify(faker.company.name()).toLowerCase()}-${faker.string.alphanumeric(6).toLowerCase()}`;
}

async function insertUser(role: "admin" | "operator" | "viewer" = "admin") {
  const [user] = await drizzle
    .insert(users)
    .values({
      email: faker.internet.email().toLowerCase(),
      passwordHash: "hash",
      role,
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
  customRoleId?: number | null;
  permissionOverridesJson?: string | null;
}) {
  await drizzle.insert(teamMembers).values({
    teamId: params.teamId,
    userId: params.userId,
    role: params.role,
    status: "active",
    customRoleId: params.customRoleId ?? null,
    permissionOverridesJson: params.permissionOverridesJson ?? null,
  });
}

async function insertCompanyRole(
  companyId: number,
  permissions: string[] = ["stock:out"],
  qrOnly = true
) {
  const [role] = await drizzle
    .insert(companyRoles)
    .values({
      companyId,
      name: `Role ${faker.string.alphanumeric(6)}`,
      permissionsJson: JSON.stringify(permissions),
      qrOnly,
    })
    .returning();
  return role;
}

async function seedCompanyAdmin() {
  const admin = await insertUser("admin");
  const company = await insertCompany();
  const team = await insertTeam(admin.id, company.id);
  await addMember({ teamId: team.id, userId: admin.id, role: "admin" });
  return { admin, company, team };
}

describe("users service", () => {
  beforeEach(async () => {
    notifyNewUserRegisteredMock.mockReset();
    notifyNewUserRegisteredMock.mockResolvedValue(undefined);
    await db.execute("PRAGMA foreign_keys = ON");
    await clearTestDb();
  });

  afterAll(() => {
    cleanupTestDb();
  });

  it("lists users for management when requester has permission", async () => {
    const { drizzle } = getTestDb();
    const [admin] = await drizzle
      .insert(users)
      .values({ email: "users-admin@example.com", passwordHash: "hash", role: "admin" })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Users Team", userId: admin.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: admin.id,
      role: "admin",
      status: "active",
    });

    const result = await getTeamUsersForManagement({
      teamId: team.id,
      requestUserId: admin.id,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.members.length).toBeGreaterThan(0);
  });

  it("rejects invalid role when creating/attaching team member", async () => {
    const { drizzle } = getTestDb();
    const [admin] = await drizzle
      .insert(users)
      .values({ email: "users-admin-2@example.com", passwordHash: "hash", role: "admin" })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Users Team 2", userId: admin.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: admin.id,
      role: "admin",
      status: "active",
    });

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: { userId: admin.id, role: "invalid" },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it("updates and removes managed member with valid permission", async () => {
    const { drizzle } = getTestDb();
    const [admin] = await drizzle
      .insert(users)
      .values({ email: "users-admin-3@example.com", passwordHash: "hash", role: "admin" })
      .returning();
    const [viewer] = await drizzle
      .insert(users)
      .values({ email: "users-viewer@example.com", passwordHash: "hash", role: "viewer" })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Users Team 3", userId: admin.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values([
      { teamId: team.id, userId: admin.id, role: "admin", status: "active" },
      { teamId: team.id, userId: viewer.id, role: "viewer", status: "active" },
    ]);

    const updateResult = await updateManagedTeamMember({
      teamId: team.id,
      targetUserId: viewer.id,
      requestUserId: admin.id,
      payload: { role: "operator" },
    });
    expect(updateResult.ok).toBe(true);
    if (!updateResult.ok) return;
    expect(updateResult.data.member.role).toBe("operator");
    expect(updateResult.data.member.customRoleId).toBeNull();
    expect(updateResult.data.member.customRoleName).toBeNull();
    expect(updateResult.data.member.permissionOverrides).toBeNull();
    expect(updateResult.data.member.qrOnly).toBe(false);
    expect(updateResult.data.member.permissions).toContain("stock:in");

    const removeResult = await removeManagedTeamMember({
      teamId: team.id,
      targetUserId: viewer.id,
      requestUserId: admin.id,
    });
    expect(removeResult.ok).toBe(true);
  });

  it("rejects own password update when unauthenticated", async () => {
    const result = await updateOwnPassword({
      requestUserId: null,
      payload: {
        currentPassword: "password123",
        newPassword: "password456",
        passwordConfirmation: "password456",
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(401);
    expect(result.error.errorCode).toBe(ERROR_CODES.USER_NOT_AUTHENTICATED);
  });

  it("rejects own password update when current password is invalid", async () => {
    const user = await createUser({
      email: "password-invalid@example.com",
      password: "password123",
      role: "admin",
    });

    const result = await updateOwnPassword({
      requestUserId: user.id,
      payload: {
        currentPassword: "wrong-password",
        newPassword: "password456",
        passwordConfirmation: "password456",
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.CURRENT_PASSWORD_INCORRECT);
  });

  it("updates own password with valid data", async () => {
    const user = await createUser({
      email: "password-valid@example.com",
      password: "password123",
      role: "admin",
    });

    const result = await updateOwnPassword({
      requestUserId: user.id,
      payload: {
        currentPassword: "password123",
        newPassword: "password456",
        passwordConfirmation: "password456",
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.messageCode).toBe("PASSWORD_UPDATED");
  });

  it("notifies when a new team member user is created", async () => {
    const { drizzle } = getTestDb();
    const [admin] = await drizzle
      .insert(users)
      .values({ email: "users-admin-create@example.com", passwordHash: "hash", role: "admin" })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Users Team Create", userId: admin.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: admin.id,
      role: "admin",
      status: "active",
    });

    const email = faker.internet.email({ provider: "equipe.com.br" }).toLowerCase();
    const password = faker.internet.password({ length: 12, memorable: false });

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: { email, password, role: "operator" },
    });

    expect(result.ok).toBe(true);
    expect(notifyNewUserRegisteredMock).toHaveBeenCalledWith({
      email,
      source: "team_member",
    });
  });

  it("does not notify when attaching an existing user to a team", async () => {
    const { drizzle } = getTestDb();
    const [admin] = await drizzle
      .insert(users)
      .values({ email: "users-admin-attach@example.com", passwordHash: "hash", role: "admin" })
      .returning();
    const [existing] = await drizzle
      .insert(users)
      .values({ email: "users-existing@example.com", passwordHash: "hash", role: "viewer" })
      .returning();
    const [team] = await drizzle
      .insert(teams)
      .values({ name: "Users Team Attach", userId: admin.id, companyId: null })
      .returning();
    await drizzle.insert(teamMembers).values({
      teamId: team.id,
      userId: admin.id,
      role: "admin",
      status: "active",
    });

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: { email: existing.email, role: "operator" },
    });

    expect(result.ok).toBe(true);
    expect(notifyNewUserRegisteredMock).not.toHaveBeenCalled();
  });

  it("assigns a custom company role to a member", async () => {
    const { admin, team, company } = await seedCompanyAdmin();
    const member = await insertUser("operator");
    const customRole = await insertCompanyRole(company.id, ["stock:out"], true);

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: {
        userId: member.id,
        role: "custom",
        customRoleId: customRole.id,
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const listed = await getTeamUsersForManagement({
      teamId: team.id,
      requestUserId: admin.id,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const assigned = listed.data.members.find((row) => row.userId === member.id);
    expect(assigned).toMatchObject({
      userId: member.id,
      role: "custom",
      customRoleId: customRole.id,
      customRoleName: customRole.name,
      permissionOverrides: null,
      qrOnly: true,
    });
    expect(assigned?.permissions).toEqual(["stock:out"]);
  });

  it("rejects custom assignment of the last team admin", async () => {
    const { admin, team, company } = await seedCompanyAdmin();
    const customRole = await insertCompanyRole(company.id);

    const result = await updateManagedTeamMember({
      teamId: team.id,
      targetUserId: admin.id,
      requestUserId: admin.id,
      payload: { role: "custom", customRoleId: customRole.id },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.LAST_ADMIN_CANNOT_BE_REMOVED);
  });

  it("stores operator permission overrides and lists them", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const operator = await insertUser("operator");
    await addMember({
      teamId: team.id,
      userId: operator.id,
      role: "operator",
    });

    const result = await updateManagedTeamMember({
      teamId: team.id,
      targetUserId: operator.id,
      requestUserId: admin.id,
      payload: { role: "operator", permissionOverrides: { "stock:in": false } },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.member.permissionOverrides).toEqual({ "stock:in": false });
    expect(result.data.member.permissions).not.toContain("stock:in");
    expect(result.data.member.permissions).toContain("stock:out");
  });

  it("clears overrides when switching operator to custom", async () => {
    const { admin, team, company } = await seedCompanyAdmin();
    const operator = await insertUser("operator");
    const customRole = await insertCompanyRole(company.id, ["stock:out"], true);
    await addMember({
      teamId: team.id,
      userId: operator.id,
      role: "operator",
    });

    const withOverrides = await updateManagedTeamMember({
      teamId: team.id,
      targetUserId: operator.id,
      requestUserId: admin.id,
      payload: { role: "operator", permissionOverrides: { "stock:in": false } },
    });
    expect(withOverrides.ok).toBe(true);

    const result = await updateManagedTeamMember({
      teamId: team.id,
      targetUserId: operator.id,
      requestUserId: admin.id,
      payload: { role: "custom", customRoleId: customRole.id },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.member.role).toBe("custom");
    expect(result.data.member.customRoleId).toBe(customRole.id);
    expect(result.data.member.permissionOverrides).toBeNull();
    expect(result.data.member.permissions).toEqual(["stock:out"]);
  });

  it("rejects customRoleId from another company", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const otherCompany = await insertCompany();
    const foreignRole = await insertCompanyRole(otherCompany.id);
    const member = await insertUser("operator");
    await addMember({
      teamId: team.id,
      userId: member.id,
      role: "operator",
    });

    const result = await updateManagedTeamMember({
      teamId: team.id,
      targetUserId: member.id,
      requestUserId: admin.id,
      payload: { role: "custom", customRoleId: foreignRole.id },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it("rejects custom role assignment without customRoleId", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const member = await insertUser("operator");

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: { userId: member.id, role: "custom" },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it("rejects custom assignment when the team has no company", async () => {
    const admin = await insertUser("admin");
    const team = await insertTeam(admin.id, null);
    await addMember({ teamId: team.id, userId: admin.id, role: "admin" });
    const member = await insertUser("operator");

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: { userId: member.id, role: "custom", customRoleId: 1 },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.COMPANY_REQUIRED);
  });

  it("ignores permissionOverrides when assigning a custom role", async () => {
    const { admin, team, company } = await seedCompanyAdmin();
    const member = await insertUser("operator");
    const customRole = await insertCompanyRole(company.id, ["stock:out"], true);

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: {
        userId: member.id,
        role: "custom",
        customRoleId: customRole.id,
        permissionOverrides: { "stock:in": false, qr_only: false },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const listed = await getTeamUsersForManagement({
      teamId: team.id,
      requestUserId: admin.id,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const assigned = listed.data.members.find((row) => row.userId === member.id);
    expect(assigned?.permissionOverrides).toBeNull();
    expect(assigned?.permissions).toEqual(["stock:out"]);
    expect(assigned?.qrOnly).toBe(true);
  });

  it("lists existing operators without overrides with all write perms including stock:in", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const operator = await insertUser("operator");
    await addMember({
      teamId: team.id,
      userId: operator.id,
      role: "operator",
    });

    const listed = await getTeamUsersForManagement({
      teamId: team.id,
      requestUserId: admin.id,
    });

    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const assigned = listed.data.members.find((row) => row.userId === operator.id);
    expect(assigned?.role).toBe("operator");
    expect(assigned?.customRoleId).toBeNull();
    expect(assigned?.customRoleName).toBeNull();
    expect(assigned?.permissionOverrides).toBeNull();
    expect(assigned?.qrOnly).toBe(false);
    expect(assigned?.permissions).toEqual([...OPERATOR_TEAM_PERMISSIONS]);
    expect(assigned?.permissions).toContain("stock:in");
  });

  it("does not create a user when attaching with a customRoleId from another company", async () => {
    const { admin, team } = await seedCompanyAdmin();
    const otherCompany = await insertCompany();
    const foreignRole = await insertCompanyRole(otherCompany.id);
    const email = faker.internet.email({ provider: "equipe.com.br" }).toLowerCase();
    const password = faker.internet.password({ length: 12, memorable: false });
    const userCountBefore = (await drizzle.select({ id: users.id }).from(users)).length;

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: {
        email,
        password,
        role: "custom",
        customRoleId: foreignRole.id,
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(notifyNewUserRegisteredMock).not.toHaveBeenCalled();
    const created = await drizzle
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email));
    expect(created).toHaveLength(0);
    const userCountAfter = (await drizzle.select({ id: users.id }).from(users)).length;
    expect(userCountAfter).toBe(userCountBefore);
  });

  it("rejects factory roles that send a customRoleId", async () => {
    const { admin, team, company } = await seedCompanyAdmin();
    const customRole = await insertCompanyRole(company.id);
    const member = await insertUser("operator");

    const result = await createOrAttachTeamMember({
      teamId: team.id,
      requestUserId: admin.id,
      payload: {
        userId: member.id,
        role: "operator",
        customRoleId: customRole.id,
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errorCode).toBe(ERROR_CODES.VALIDATION_ERROR);
  });
});
