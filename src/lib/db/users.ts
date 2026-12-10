import { sqlite } from "@/db/client";
import { companyMembers, superAdminUsers, teamMembers, teams, users } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import { hasAffectedRows } from "./mutation-result";
import { hashPassword, verifyPassword } from "@/lib/auth";
import type { User, UserRole } from "@/db/schema";
import { countEq, findFirstEq, updateEqReturning } from "@/lib/db/sqlite-first";

/**
 * Create a new user
 */
export async function createUser(data: {
  email: string;
  password: string;
  role?: UserRole;
}): Promise<User> {
  const passwordHash = await hashPassword(data.password);

  const [user] = await sqlite
    .insert(users)
    .values({
      email: data.email,
      passwordHash,
      role: data.role || "admin",
    })
    .returning();

  return user;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  return findFirstEq(users, users.email, email);
}

export async function findUserById(id: number): Promise<User | null> {
  return findFirstEq(users, users.id, id);
}

/**
 * Verify user credentials
 */
export async function verifyUserCredentials(
  email: string,
  password: string
): Promise<User | null> {
  const user = await findUserByEmail(email);
  if (!user) {
    return null;
  }

  const isValid = await verifyPassword(password, user.passwordHash);
  if (!isValid) {
    return null;
  }

  return user;
}

/**
 * Update user password
 */
export async function updateUserPassword(
  userId: number,
  newPassword: string
): Promise<User> {
  const passwordHash = await hashPassword(newPassword);

  const [user] = await sqlite
    .update(users)
    .set({
      passwordHash,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  return user;
}

/**
 * Set reset password token
 */
export async function setResetPasswordToken(
  userId: number,
  token: string
): Promise<User> {
  const [user] = await sqlite
    .update(users)
    .set({
      resetPasswordToken: token,
      resetPasswordSentAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  return user;
}

/**
 * Clear reset password token
 */
export async function clearResetPasswordToken(userId: number): Promise<User> {
  const [user] = await sqlite
    .update(users)
    .set({
      resetPasswordToken: null,
      resetPasswordSentAt: null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  return user;
}

/**
 * List all users (for admin management)
 */
export async function listUsers(): Promise<User[]> {
  return sqlite.select().from(users);
}

/**
 * List all users ordered by email for admin management screens.
 */
export async function listUsersOrdered(): Promise<User[]> {
  return sqlite.select().from(users).orderBy(asc(users.email));
}

/**
 * Count teams owned by a user (teams.user_id).
 */
export async function countTeamsOwnedByUser(userId: number): Promise<number> {
  return countEq(teams, teams.userId, userId);
}

/**
 * Delete a user and related membership rows.
 */
export async function deleteUserAccount(userId: number): Promise<boolean> {
  return sqlite.transaction(async (tx) => {
    await tx.delete(teamMembers).where(eq(teamMembers.userId, userId));
    await tx.delete(companyMembers).where(eq(companyMembers.userId, userId));
    await tx.delete(superAdminUsers).where(eq(superAdminUsers.userId, userId));

    const result = await tx.delete(users).where(eq(users.id, userId));
    return hasAffectedRows(result);
  });
}

/**
 * List platform users with admin-level roles.
 */
export async function listAdminUsers(): Promise<User[]> {
  return sqlite
    .select()
    .from(users)
    .where(eq(users.role, "admin"))
    .orderBy(asc(users.email));
}

/**
 * Update a user role
 */
async function updateUserById(userId: number, values: Partial<typeof users.$inferInsert>) {
  return updateEqReturning(users, users.id, userId, values, "User not found");
}

export async function updateUserRole(userId: number, role: UserRole): Promise<User> {
  return updateUserById(userId, { role });
}

/**
 * Update user email
 */
export async function updateUserEmail(userId: number, email: string): Promise<User | null> {
  const [user] = await sqlite
    .update(users)
    .set({
      email,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  return user ?? null;
}
