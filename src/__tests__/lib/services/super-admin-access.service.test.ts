import { faker } from "@faker-js/faker";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODES } from "@/lib/errors";
import {
  ensureSuperAdminAccess,
  isEmailInSuperAdminAllowlist,
  userHasSuperAdminAccess,
} from "@/lib/services/super-admin-access";

const findUserByIdMock = vi.fn();
const isSuperAdminUserMock = vi.fn();

vi.mock("@/lib/db/users", () => ({
  findUserById: (...args: unknown[]) => findUserByIdMock(...args),
}));

vi.mock("@/lib/db/super-admin", () => ({
  isSuperAdminUser: (...args: unknown[]) => isSuperAdminUserMock(...args),
}));

describe("super-admin-access", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.SUPER_ADMIN_EMAILS;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("matches allowlisted emails case-insensitively", () => {
    const email = faker.internet.email();
    process.env.SUPER_ADMIN_EMAILS = ` ${email.toUpperCase()} , other@example.com `;

    expect(isEmailInSuperAdminAllowlist(email.toLowerCase())).toBe(true);
    expect(isEmailInSuperAdminAllowlist("nobody@example.com")).toBe(false);
    process.env.SUPER_ADMIN_EMAILS = "x, ,";
    expect(isEmailInSuperAdminAllowlist("x")).toBe(true);
    expect(isEmailInSuperAdminAllowlist("")).toBe(false);
  });

  it("returns unauthenticated when the request user id is missing", async () => {
    const result = await ensureSuperAdminAccess(null);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(401);
    expect(result.error.errorCode).toBe(ERROR_CODES.USER_NOT_AUTHENTICATED);
  });

  it("returns forbidden when the user is not a super admin", async () => {
    findUserByIdMock.mockResolvedValue({
      id: 7,
      email: faker.internet.email(),
      role: "admin",
    });
    isSuperAdminUserMock.mockResolvedValue(false);

    const result = await ensureSuperAdminAccess(7);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(403);
    expect(result.error.errorCode).toBe(ERROR_CODES.INSUFFICIENT_PERMISSIONS);
  });

  it("returns unauthenticated when the user id is unknown", async () => {
    findUserByIdMock.mockResolvedValue(null);

    const result = await ensureSuperAdminAccess(99);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(401);
    expect(result.error.errorCode).toBe(ERROR_CODES.USER_NOT_AUTHENTICATED);
  });

  it("allows a user with the super_admin role", async () => {
    const user = {
      id: 3,
      email: faker.internet.email(),
      role: "super_admin",
    };
    findUserByIdMock.mockResolvedValue(user);
    isSuperAdminUserMock.mockResolvedValue(false);

    const result = await ensureSuperAdminAccess(3);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual(user);
  });

  it("allows a user flagged in the super_admin table", async () => {
    const user = { id: 8, email: faker.internet.email(), role: "admin" };
    findUserByIdMock.mockResolvedValue(user);
    isSuperAdminUserMock.mockResolvedValue(true);

    expect(await userHasSuperAdminAccess(user)).toBe(true);
    const result = await ensureSuperAdminAccess(8);
    expect(result.ok).toBe(true);
  });

  it("allows an allowlisted email even without the super_admin role", async () => {
    const email = faker.internet.email().toLowerCase();
    process.env.SUPER_ADMIN_EMAILS = email;
    const user = { id: 42, email, role: "admin" };
    findUserByIdMock.mockResolvedValue(user);
    isSuperAdminUserMock.mockResolvedValue(false);

    const result = await ensureSuperAdminAccess(42);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual(user);
  });
});
