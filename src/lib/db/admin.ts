import { and, count, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { sqlite } from "@/db/client";
import {
  companies,
  items,
  stockTransactions,
  teamMembers,
  teams,
  users,
} from "@/db/schema";
import {
  getAdminTeamContactStatusesByIds,
  getAdminTeamNotesByIds,
  getAdminTeamPipelineStatusesByIds,
  type AdminPipelineStatus,
} from "@/lib/db/admin-internal";

type TeamRow = {
  team: typeof teams.$inferSelect;
  ownerEmail: string | null;
  companyName: string | null;
};

type AdminContactMaps = {
  noteByTeam: Map<number, string | null>;
  pipelineStatusByTeam: Map<number, AdminPipelineStatus | null>;
  contactStatusByTeam: Map<number, { lastEmailSentAt: Date | null }>;
};

type AdminTeamStatCounts = {
  itemCountByTeam: Map<number, number>;
  transactionCountByTeam: Map<number, number>;
  memberCountByTeam: Map<number, number>;
};

function buildSearchCondition(search: string | undefined): SQL | undefined {
  const normalized = search?.trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }

  const pattern = `%${normalized}%`;
  return or(
    sql`lower(${teams.name}) like ${pattern}`,
    sql`lower(coalesce(${companies.name}, '')) like ${pattern}`,
  );
}

function mapGetOrNull<T>(map: Map<number, T>, id: number): T | null {
  return map.get(id) ?? null;
}

function lastEmailSentAtOrNull(
  contact: { lastEmailSentAt: Date | null } | undefined,
): Date | null {
  return contact?.lastEmailSentAt ?? null;
}

function countFromMap(map: Map<number, number>, id: number): number {
  return map.get(id) || 0;
}

function sqlCount(row: { count: number } | undefined): number {
  return row?.count ?? 0;
}

function withAdminTeamContactFields(
  row: TeamRow,
  contactMaps: AdminContactMaps,
) {
  return {
    ...row.team,
    notes: mapGetOrNull(contactMaps.noteByTeam, row.team.id),
    adminPipelineStatus: mapGetOrNull(
      contactMaps.pipelineStatusByTeam,
      row.team.id,
    ),
    adminLastEmailSentAt: lastEmailSentAtOrNull(
      contactMaps.contactStatusByTeam.get(row.team.id),
    ),
    ownerEmail: row.ownerEmail ?? null,
    companyName: row.companyName ?? null,
  };
}

function toAdminTeamWithStats(
  row: TeamRow,
  statCounts: AdminTeamStatCounts,
  contactMaps: AdminContactMaps,
) {
  return {
    ...withAdminTeamContactFields(row, contactMaps),
    itemCount: countFromMap(statCounts.itemCountByTeam, row.team.id),
    transactionCount: countFromMap(
      statCounts.transactionCountByTeam,
      row.team.id,
    ),
    memberCount: countFromMap(statCounts.memberCountByTeam, row.team.id),
    teamRole: "admin",
    canDeleteTeam: true,
  };
}

function adminTeamSelect() {
  return sqlite
    .select({
      team: teams,
      ownerEmail: users.email,
      companyName: companies.name,
    })
    .from(teams)
    .leftJoin(users, eq(teams.userId, users.id))
    .leftJoin(companies, eq(teams.companyId, companies.id));
}

async function listAdminTeamRows(
  searchCondition: SQL | undefined,
  pageSize: number,
  offset: number,
): Promise<TeamRow[]> {
  const baseQuery = adminTeamSelect();
  if (searchCondition) {
    return baseQuery
      .where(searchCondition)
      .orderBy(desc(teams.createdAt))
      .limit(pageSize)
      .offset(offset);
  }
  return baseQuery
    .orderBy(desc(teams.createdAt))
    .limit(pageSize)
    .offset(offset);
}

async function countAdminTeams(
  searchCondition: SQL | undefined,
): Promise<number> {
  const countQuery = sqlite
    .select({ count: count() })
    .from(teams)
    .leftJoin(companies, eq(teams.companyId, companies.id));
  if (!searchCondition) {
    const [countRow] = await countQuery;
    return sqlCount(countRow);
  }
  const [countRow] = await countQuery.where(searchCondition);
  return sqlCount(countRow);
}

async function loadAdminTeamStatCounts(
  teamIds: number[],
): Promise<AdminTeamStatCounts> {
  const [itemCounts, transactionCounts, memberCounts] = await Promise.all([
    sqlite
      .select({ teamId: items.teamId, count: count() })
      .from(items)
      .where(inArray(items.teamId, teamIds))
      .groupBy(items.teamId),
    sqlite
      .select({ teamId: stockTransactions.teamId, count: count() })
      .from(stockTransactions)
      .where(inArray(stockTransactions.teamId, teamIds))
      .groupBy(stockTransactions.teamId),
    sqlite
      .select({ teamId: teamMembers.teamId, count: count() })
      .from(teamMembers)
      .where(
        and(
          inArray(teamMembers.teamId, teamIds),
          eq(teamMembers.status, "active"),
        ),
      )
      .groupBy(teamMembers.teamId),
  ]);

  return {
    itemCountByTeam: new Map(itemCounts.map((row) => [row.teamId, row.count])),
    transactionCountByTeam: new Map(
      transactionCounts.map((row) => [row.teamId, row.count]),
    ),
    memberCountByTeam: new Map(
      memberCounts.map((row) => [row.teamId, row.count]),
    ),
  };
}

async function loadAdminContactMaps(
  teamIds: number[],
): Promise<AdminContactMaps> {
  const [noteByTeam, pipelineStatusByTeam, contactStatusByTeam] =
    await Promise.all([
      getAdminTeamNotesByIds(teamIds),
      getAdminTeamPipelineStatusesByIds(teamIds),
      getAdminTeamContactStatusesByIds(teamIds),
    ]);
  return { noteByTeam, pipelineStatusByTeam, contactStatusByTeam };
}

export async function getAdminTeamsWithStats(params: {
  page: number;
  pageSize: number;
  search?: string;
}) {
  const offset = (params.page - 1) * params.pageSize;
  const searchCondition = buildSearchCondition(params.search);
  const rows = await listAdminTeamRows(
    searchCondition,
    params.pageSize,
    offset,
  );
  const total = await countAdminTeams(searchCondition);
  const teamIds = rows.map((row) => row.team.id);
  if (teamIds.length === 0) {
    return { teams: [], total };
  }

  const statCounts = await loadAdminTeamStatCounts(teamIds);
  const contactMaps = await loadAdminContactMaps(teamIds);

  return {
    teams: rows.map((row) =>
      toAdminTeamWithStats(row, statCounts, contactMaps),
    ),
    total,
  };
}

export async function getAdminTeamsByIds(teamIds: number[]) {
  if (teamIds.length === 0) {
    return [];
  }

  const rows = await adminTeamSelect().where(inArray(teams.id, teamIds));
  const contactMaps = await loadAdminContactMaps(teamIds);

  return rows.map((row) => withAdminTeamContactFields(row, contactMaps));
}
