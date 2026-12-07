import { sqlite } from "@/db/client";
import {
  companyMembers,
  companyRoles,
  teamMembers,
  teams,
  users,
} from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { TeamMemberRole } from "@/db/schema";

function assignmentColumns(data: {
  role: TeamMemberRole;
  customRoleId: number | null;
  permissionOverridesJson: string | null;
}) {
  return {
    role: data.role,
    customRoleId: data.role === "custom" ? data.customRoleId : null,
    permissionOverridesJson:
      data.role === "operator" ? data.permissionOverridesJson : null,
  };
}

export async function getTeamMembers(teamId: number) {
  return sqlite
    .select()
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.status, "active")
      )
    );
}

export async function getActiveTeamMemberRole(teamId: number, userId: number) {
  const [membership] = await sqlite
    .select({ role: teamMembers.role })
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.userId, userId),
        eq(teamMembers.status, "active")
      )
    )
    .limit(1);

  return membership?.role ?? null;
}

export async function getTeamMemberAccessRow(teamId: number, userId: number) {
  const [membership] = await sqlite
    .select({
      role: teamMembers.role,
      customRoleId: teamMembers.customRoleId,
      permissionOverridesJson: teamMembers.permissionOverridesJson,
    })
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.userId, userId),
        eq(teamMembers.status, "active")
      )
    )
    .limit(1);

  return membership ?? null;
}

export async function countActiveTeamAdmins(teamId: number) {
  const memberships = await sqlite
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.status, "active"),
        eq(teamMembers.role, "admin")
      )
    );

  return memberships.length;
}

export async function getTeamMembersWithUsers(teamId: number) {
  return sqlite
    .select({
      userId: teamMembers.userId,
      email: users.email,
      role: teamMembers.role,
      status: teamMembers.status,
      customRoleId: teamMembers.customRoleId,
      permissionOverridesJson: teamMembers.permissionOverridesJson,
      customRoleName: companyRoles.name,
      customRolePermissionsJson: companyRoles.permissionsJson,
      customRoleQrOnly: companyRoles.qrOnly,
    })
    .from(teamMembers)
    .innerJoin(users, eq(users.id, teamMembers.userId))
    .leftJoin(companyRoles, eq(companyRoles.id, teamMembers.customRoleId))
    .where(
      and(eq(teamMembers.teamId, teamId), eq(teamMembers.status, "active"))
    );
}

export async function getCompanyActiveUsers(companyId: number) {
  const memberships = await sqlite
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(
      and(
        eq(companyMembers.companyId, companyId),
        eq(companyMembers.status, "active")
      )
    );

  if (memberships.length === 0) {
    return [];
  }

  const userIds = memberships.map((membership) => membership.userId);
  return sqlite
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(inArray(users.id, userIds));
}

export async function getCompanyTeams(companyId: number) {
  return sqlite
    .select({
      id: teams.id,
      name: teams.name,
      stripeSubscriptionId: teams.stripeSubscriptionId,
      stripeSubscriptionStatus: teams.stripeSubscriptionStatus,
      stripeCurrentPeriodEnd: teams.stripeCurrentPeriodEnd,
      manualTrialEndsAt: teams.manualTrialEndsAt,
    })
    .from(teams)
    .where(eq(teams.companyId, companyId));
}

export async function getCompanyTeamsByIds(companyId: number, teamIds: number[]) {
  if (teamIds.length === 0) {
    return [];
  }

  return sqlite
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.companyId, companyId), inArray(teams.id, teamIds)));
}

export async function findUserByEmail(email: string) {
  const [user] = await sqlite
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  return user ?? null;
}

export async function isActiveCompanyMember(companyId: number, userId: number) {
  const [membership] = await sqlite
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(
      and(
        eq(companyMembers.companyId, companyId),
        eq(companyMembers.userId, userId),
        eq(companyMembers.status, "active")
      )
    )
    .limit(1);

  return !!membership;
}

export async function ensureActiveCompanyMember(companyId: number, userId: number) {
  await sqlite
    .insert(companyMembers)
    .values({
      companyId,
      userId,
      role: "member",
      status: "active",
    })
    .onConflictDoUpdate({
      target: [companyMembers.companyId, companyMembers.userId],
      set: {
        status: "active",
        updatedAt: new Date(),
      },
    });
}

export async function upsertTeamMember(data: {
  teamId: number;
  userId: number;
  role: TeamMemberRole;
  customRoleId: number | null;
  permissionOverridesJson: string | null;
}) {
  const assignment = assignmentColumns(data);
  await sqlite
    .insert(teamMembers)
    .values({
      teamId: data.teamId,
      userId: data.userId,
      status: "active",
      ...assignment,
    })
    .onConflictDoUpdate({
      target: [teamMembers.teamId, teamMembers.userId],
      set: {
        ...assignment,
        status: "active",
        updatedAt: new Date(),
      },
    });
}

export async function updateTeamMemberRole(data: {
  teamId: number;
  userId: number;
  role: TeamMemberRole;
  customRoleId: number | null;
  permissionOverridesJson: string | null;
}) {
  const [membership] = await sqlite
    .update(teamMembers)
    .set({
      ...assignmentColumns(data),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(teamMembers.teamId, data.teamId),
        eq(teamMembers.userId, data.userId),
        eq(teamMembers.status, "active")
      )
    )
    .returning();

  return membership ?? null;
}

export async function suspendTeamMember(teamId: number, userId: number) {
  const [membership] = await sqlite
    .update(teamMembers)
    .set({
      status: "suspended",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.userId, userId),
        eq(teamMembers.status, "active")
      )
    )
    .returning();

  return membership ?? null;
}
