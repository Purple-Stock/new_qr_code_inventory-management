# Granular team roles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Company-level custom user types with checkbox permissions, locked assignment, operator per-person revokes, and a QR-only Scan screen that can stock-out.

**Architecture:** Pure `resolveEffectiveTeamAccess` decides permissions. `authorizeTeamPermission` loads membership + `company_roles` and calls it. `stock:write` splits into `stock:in|out|move|adjust`. Custom types live on `company_roles`; `team_members.custom_role_id` / `permission_overrides` store assignment. UI: settings panel + Scan stepper + `qrOnly` nav gate in `teams/[id]/layout.tsx`.

**Tech Stack:** Next.js App Router, Drizzle + SQLite, Vitest, Testing Library, `@faker-js/faker`, i18n en/pt-BR/fr.

**Spec:** `docs/superpowers/specs/2026-12-07-granular-team-roles-design.md`

**Branch:** from `origin/develop`. Repo `next-qr-code-invetory-management`. Do not touch white-label forks.

**Verify:** `npm test` (and the file path in each task). Gate before PR: `npm run verify:architecture && npm test`.

---

## File map

Create:

- `src/lib/team-permissions.ts` — defaults, overrides, resolver (no DB)
- `src/db/migrations/012_add_company_roles.sql` + `.down.sql`
- `src/lib/db/company-roles.ts`
- `src/lib/services/company-roles.ts`
- `src/app/api/teams/[id]/company-roles/route.ts`
- `src/app/api/teams/[id]/company-roles/[roleId]/route.ts`
- `src/app/teams/[id]/layout.tsx`
- `src/components/shared/TeamAccessProvider.tsx`
- `src/app/teams/[id]/settings/_components/CompanyRolesPanel.tsx`
- `src/__tests__/lib/team-permissions.test.ts`
- `src/__tests__/lib/services/company-roles.service.test.ts`
- `src/__tests__/api/teams/company-roles-route.test.ts`
- `src/__tests__/components/team-layout-qr-only.test.tsx`
- `src/__tests__/app/teams/scan/scan-stock-out.test.tsx`

Modify:

- `src/db/schema.ts` — `TeamMemberRole` + `companyRoles` + member columns
- `src/lib/permissions.ts` — split stock keys, load effective access
- `src/lib/errors.ts` — new codes
- `src/lib/db/team-members.ts` — custom role + overrides on upsert/update/list
- `src/lib/services/stock-transactions.ts` — permission by transaction type
- `src/lib/services/users.ts` + `types.ts` + `mappers.ts`
- `src/lib/services/team-dashboard.ts` — expose access on team DTO
- `src/components/shared/TeamLayout.tsx`
- `src/app/teams/[id]/scan/_components/ScanPageClient.tsx` + `page.tsx`
- `src/app/teams/[id]/stock-out/_actions/createStockTransaction.ts` — also revalidate scan
- `src/app/teams/[id]/settings/_components/SettingsPageClient.tsx`
- `src/components/AddUserToTeamsModal.tsx`
- `src/lib/i18n/translations/{en,pt-BR,fr}.ts`
- `src/__tests__/helpers/test-db.ts` — delete `company_roles`
- existing stock-transactions + users service tests

---

### Task 1: Pure access resolver

**Files:**
- Create: `src/lib/team-permissions.ts`
- Test: `src/__tests__/lib/team-permissions.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { faker } from "@faker-js/faker";
import {
  ADMIN_TEAM_PERMISSIONS,
  OPERATOR_TEAM_PERMISSIONS,
  QR_ONLY_STOCK_OUT_PRESET,
  hasTeamPermission,
  resolveEffectiveTeamAccess,
  stockPermissionForTransactionType,
  validateCustomRolePayload,
} from "@/lib/team-permissions";

describe("resolveEffectiveTeamAccess", () => {
  it("gives admin every team permission and qrOnly false", () => {
    const access = resolveEffectiveTeamAccess({
      role: "admin",
      customRole: null,
      permissionOverrides: null,
    });
    expect(access.qrOnly).toBe(false);
    expect(access.permissions).toEqual(ADMIN_TEAM_PERMISSIONS);
    expect(hasTeamPermission(access, "team:delete")).toBe(true);
    expect(hasTeamPermission(access, "stock:in")).toBe(true);
  });

  it("gives viewer no write permissions", () => {
    const access = resolveEffectiveTeamAccess({
      role: "viewer",
      customRole: null,
      permissionOverrides: null,
    });
    expect(access.permissions).toEqual([]);
    expect(access.qrOnly).toBe(false);
  });

  it("gives operator full write without team admin keys", () => {
    const access = resolveEffectiveTeamAccess({
      role: "operator",
      customRole: null,
      permissionOverrides: null,
    });
    expect(access.permissions).toEqual(OPERATOR_TEAM_PERMISSIONS);
    expect(hasTeamPermission(access, "team:update")).toBe(false);
    expect(hasTeamPermission(access, "stock:in")).toBe(true);
  });

  it("revokes operator stock:in when override is false and can set qr_only", () => {
    const access = resolveEffectiveTeamAccess({
      role: "operator",
      customRole: null,
      permissionOverrides: { "stock:in": false, qr_only: true },
    });
    expect(hasTeamPermission(access, "stock:in")).toBe(false);
    expect(hasTeamPermission(access, "stock:out")).toBe(true);
    expect(access.qrOnly).toBe(true);
  });

  it("uses the custom role and ignores member overrides", () => {
    const customId = faker.number.int({ min: 1, max: 99 });
    const access = resolveEffectiveTeamAccess({
      role: "custom",
      customRole: {
        id: customId,
        permissions: ["stock:out"],
        qrOnly: true,
      },
      permissionOverrides: { "stock:in": true, qr_only: false },
    });
    expect(access.customRoleId).toBe(customId);
    expect(access.permissions).toEqual(["stock:out"]);
    expect(access.qrOnly).toBe(true);
    expect(hasTeamPermission(access, "stock:in")).toBe(false);
  });

  it("maps transaction types to stock permissions", () => {
    expect(stockPermissionForTransactionType("stock_in")).toBe("stock:in");
    expect(stockPermissionForTransactionType("stock_out")).toBe("stock:out");
    expect(stockPermissionForTransactionType("move")).toBe("stock:move");
    expect(stockPermissionForTransactionType("adjust")).toBe("stock:adjust");
  });

  it("rejects qr_only without stock:out and strips team admin keys", () => {
    const missingOut = validateCustomRolePayload({
      name: "Patio",
      permissions: ["item:write"],
      qrOnly: true,
    });
    expect(missingOut.ok).toBe(false);

    const stripped = validateCustomRolePayload({
      name: "Patio",
      permissions: ["stock:out", "team:delete"],
      qrOnly: true,
    });
    expect(stripped.ok).toBe(true);
    if (stripped.ok) {
      expect(stripped.data.permissions).toEqual(["stock:out"]);
      expect(stripped.data.qrOnly).toBe(true);
      expect(stripped.data.name).toBe("Patio");
    }
  });

  it("exposes the Baixa no QR preset", () => {
    expect(QR_ONLY_STOCK_OUT_PRESET).toEqual({
      permissions: ["stock:out"],
      qrOnly: true,
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/lib/team-permissions.test.ts`

Expected: FAIL resolving `@/lib/team-permissions`

- [ ] **Step 3: Write minimal implementation**

`src/lib/team-permissions.ts`:

```ts
import type { StockTransactionType, TeamMemberRole } from "@/db/schema";

export const TEAM_WRITE_PERMISSIONS = [
  "item:write",
  "item:delete",
  "location:write",
  "location:delete",
  "stock:in",
  "stock:out",
  "stock:move",
  "stock:adjust",
  "transaction:delete",
] as const;

export type TeamWritePermission = (typeof TEAM_WRITE_PERMISSIONS)[number];

export type TeamPermission =
  | "team:update"
  | "team:delete"
  | TeamWritePermission;

export type PermissionOverrides = Partial<
  Record<TeamWritePermission | "qr_only", boolean>
>;

export type EffectiveTeamAccess = {
  role: TeamMemberRole;
  customRoleId: number | null;
  qrOnly: boolean;
  permissions: readonly TeamPermission[];
};

export const OPERATOR_TEAM_PERMISSIONS: readonly TeamWritePermission[] =
  TEAM_WRITE_PERMISSIONS;

export const ADMIN_TEAM_PERMISSIONS: readonly TeamPermission[] = [
  "team:update",
  "team:delete",
  ...TEAM_WRITE_PERMISSIONS,
];

export const QR_ONLY_STOCK_OUT_PRESET = {
  permissions: ["stock:out"] as TeamWritePermission[],
  qrOnly: true,
};

const STOCK_PERMISSION_BY_TYPE: Record<
  Exclude<StockTransactionType, "count">,
  TeamWritePermission
> = {
  stock_in: "stock:in",
  stock_out: "stock:out",
  move: "stock:move",
  adjust: "stock:adjust",
};

export function stockPermissionForTransactionType(
  transactionType: StockTransactionType
): TeamWritePermission | null {
  if (transactionType === "count") return null;
  return STOCK_PERMISSION_BY_TYPE[transactionType];
}

export function hasTeamPermission(
  access: EffectiveTeamAccess,
  permission: TeamPermission
): boolean {
  return access.permissions.includes(permission);
}

function isTeamWritePermission(value: string): value is TeamWritePermission {
  return (TEAM_WRITE_PERMISSIONS as readonly string[]).includes(value);
}

export function resolveEffectiveTeamAccess(input: {
  role: TeamMemberRole;
  customRole: {
    id: number;
    permissions: TeamWritePermission[];
    qrOnly: boolean;
  } | null;
  permissionOverrides: PermissionOverrides | null;
}): EffectiveTeamAccess {
  if (input.role === "admin") {
    return {
      role: "admin",
      customRoleId: null,
      qrOnly: false,
      permissions: ADMIN_TEAM_PERMISSIONS,
    };
  }

  if (input.role === "viewer") {
    return {
      role: "viewer",
      customRoleId: null,
      qrOnly: false,
      permissions: [],
    };
  }

  if (input.role === "custom") {
    const customRole = input.customRole;
    if (!customRole) {
      return {
        role: "custom",
        customRoleId: null,
        qrOnly: false,
        permissions: [],
      };
    }
    return {
      role: "custom",
      customRoleId: customRole.id,
      qrOnly: customRole.qrOnly,
      permissions: customRole.permissions.filter(isTeamWritePermission),
    };
  }

  const overrides = input.permissionOverrides ?? {};
  const permissions = OPERATOR_TEAM_PERMISSIONS.filter(
    (permission) => overrides[permission] !== false
  );
  return {
    role: "operator",
    customRoleId: null,
    qrOnly: overrides.qr_only === true,
    permissions,
  };
}

export function validateCustomRolePayload(payload: {
  name: unknown;
  permissions: unknown;
  qrOnly: unknown;
}):
  | { ok: true; data: { name: string; permissions: TeamWritePermission[]; qrOnly: boolean } }
  | { ok: false; error: string } {
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (name.length < 2 || name.length > 40) {
    return { ok: false, error: "Role name must be between 2 and 40 characters" };
  }
  const rawPermissions = Array.isArray(payload.permissions)
    ? payload.permissions
    : [];
  const permissions = [
    ...new Set(
      rawPermissions.filter(
        (value): value is TeamWritePermission =>
          typeof value === "string" && isTeamWritePermission(value)
      )
    ),
  ];
  const qrOnly = payload.qrOnly === true;
  if (qrOnly && !permissions.includes("stock:out")) {
    return { ok: false, error: "QR-only roles require stock out" };
  }
  return { ok: true, data: { name, permissions, qrOnly } };
}
```

Temporarily extend `TeamMemberRole` in `src/db/schema.ts` to include `"custom"` if the test import fails on the type (do the schema change fully in Task 2 if you prefer to keep this task type-only with a local union). Preferred: add `"custom"` to `TeamMemberRole` now:

```ts
export type TeamMemberRole = "admin" | "operator" | "viewer" | "custom";
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/lib/team-permissions.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/team-permissions.ts src/__tests__/lib/team-permissions.test.ts src/db/schema.ts
git commit -m "feat: resolve granular team access without hitting the database"
```

---

### Task 2: Schema and migration

**Files:**
- Create: `src/db/migrations/012_add_company_roles.sql`
- Create: `src/db/migrations/012_add_company_roles.down.sql`
- Modify: `src/db/schema.ts`
- Modify: `src/__tests__/helpers/test-db.ts`
- Test: `src/__tests__/db/company-roles-schema.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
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
      .values({ name: faker.company.name() })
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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/db/company-roles-schema.test.ts`

Expected: FAIL (`companyRoles` / table missing)

- [ ] **Step 3: Write migration and schema**

`012_add_company_roles.sql`:

```sql
CREATE TABLE company_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  qr_only INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX index_company_roles_on_company_id_and_name
  ON company_roles (company_id, name);
CREATE INDEX index_company_roles_on_company_id ON company_roles (company_id);

ALTER TABLE team_members ADD COLUMN custom_role_id INTEGER;
ALTER TABLE team_members ADD COLUMN permission_overrides_json TEXT;
```

`012_add_company_roles.down.sql`:

```sql
ALTER TABLE team_members DROP COLUMN permission_overrides_json;
ALTER TABLE team_members DROP COLUMN custom_role_id;
DROP INDEX IF EXISTS index_company_roles_on_company_id_and_name;
DROP INDEX IF EXISTS index_company_roles_on_company_id;
DROP TABLE IF EXISTS company_roles;
```

In `schema.ts`, after `companyMembers`:

```ts
export const companyRoles = sqliteTable(
  "company_roles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id),
    name: text("name").notNull(),
    permissionsJson: text("permissions_json").notNull(),
    qrOnly: integer("qr_only", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    companyNameIdx: uniqueIndex("index_company_roles_on_company_id_and_name").on(
      table.companyId,
      table.name
    ),
    companyIdIdx: index("index_company_roles_on_company_id").on(table.companyId),
  })
);
```

On `teamMembers` add:

```ts
customRoleId: integer("custom_role_id"),
permissionOverridesJson: text("permission_overrides_json"),
```

`TeamMemberRole` already includes `"custom"` from Task 1.

In `clearTestDb`, delete `company_roles` **before** `companies`:

```ts
{ sql: "DELETE FROM team_members" },
{ sql: "DELETE FROM company_roles" },
{ sql: "DELETE FROM company_members" },
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/db/company-roles-schema.test.ts`

Expected: PASS (globalSetup applies 012 onto a fresh `src/db.test.sqlite`)

- [ ] **Step 5: Commit**

```bash
git add src/db/schema.ts src/db/migrations/012_add_company_roles.sql src/db/migrations/012_add_company_roles.down.sql src/__tests__/helpers/test-db.ts src/__tests__/db/company-roles-schema.test.ts
git commit -m "feat: add company_roles and team member permission columns"
```

---

### Task 3: Authorize with effective access

**Files:**
- Modify: `src/lib/permissions.ts`
- Modify: `src/lib/db/team-members.ts`
- Create: `src/lib/db/company-roles.ts` (read helpers used by authorize)
- Test: `src/__tests__/lib/permissions-team-access.test.ts`

- [ ] **Step 1: Write the failing test**

Insert company + custom role `stock:out` + `qrOnly`, member `role: custom`, then:

```ts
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
```

Second case: operator with `permissionOverridesJson: JSON.stringify({ "stock:in": false })` — `stock:out` ok, `stock:in` 403.

Use `vi.doMock("@/db/client", () => ({ sqlite: drizzle }))` like `stock-transactions.service.test.ts`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/lib/permissions-team-access.test.ts`

Expected: FAIL (`stock:out` is not a Permission)

- [ ] **Step 3: Wire loader + new permission keys**

Replace `"stock:write"` on `Permission` with `"stock:in" | "stock:out" | "stock:move" | "stock:adjust"`. Keep user-level `permissionMatrix` in sync (admin+operator for the four stock keys).

`getTeamAccessContext` must select `role`, `customRoleId`, `permissionOverridesJson`, load `company_roles` when `customRoleId` is set, parse overrides JSON, call `resolveEffectiveTeamAccess`, attach `access` to the return.

`authorizeTeamPermission` uses `hasTeamPermission(access, permission)` instead of `canTeam(teamRole, permission)`.

Add `getTeamMemberAccessRow(teamId, userId)` in `src/lib/db/team-members.ts`.

Add `findCompanyRoleById(id)` in `src/lib/db/company-roles.ts`.

Keep `authorizeTeamAccess` returning `teamRole` for callers; also return `access: EffectiveTeamAccess`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/__tests__/lib/permissions-team-access.test.ts src/__tests__/lib/services/stock-transactions.service.test.ts src/__tests__/lib/services/items.service.test.ts`

Expected: permissions test PASS. Other suites may fail on `stock:write` until Task 4 — if they fail only there, continue. If they fail on TypeScript compile of `"stock:write"`, do Task 4 immediately in the same commit.

- [ ] **Step 5: Commit**

```bash
git add src/lib/permissions.ts src/lib/db/team-members.ts src/lib/db/company-roles.ts src/__tests__/lib/permissions-team-access.test.ts
git commit -m "feat: authorize team actions from effective member access"
```

---

### Task 4: Stock transaction permission by type

**Files:**
- Modify: `src/lib/services/stock-transactions.ts`
- Modify: `src/__tests__/lib/services/stock-transactions.service.test.ts`

- [ ] **Step 1: Write the failing test**

Reuse the custom “Baixa no QR” member from Task 3 setup (helper in the test file is fine).

```ts
it("allows stock_out and rejects stock_in for a QR-out custom role", async () => {
  // seed item with currentStock 5, custom member
  const outResult = await createTeamStockTransaction({
    teamId: team.id,
    requestUserId: customUser.id,
    payload: {
      itemId: item.id,
      transactionType: "stock_out",
      quantity: 1,
      locationId: location.id,
    },
  });
  expect(outResult.ok).toBe(true);

  const inResult = await createTeamStockTransaction({
    teamId: team.id,
    requestUserId: customUser.id,
    payload: {
      itemId: item.id,
      transactionType: "stock_in",
      quantity: 1,
      locationId: location.id,
    },
  });
  expect(inResult.ok).toBe(false);
  if (!inResult.ok) {
    expect(inResult.error.status).toBe(403);
    expect(inResult.error.errorCode).toBe(ERROR_CODES.INSUFFICIENT_PERMISSIONS);
  }
});
```

Keep the existing happy-path `stock_in` test for a team admin — it must still pass.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/lib/services/stock-transactions.service.test.ts`

Expected: FAIL (still authorizing `stock:write` / type error)

- [ ] **Step 3: Map type → permission**

```ts
import { stockPermissionForTransactionType } from "@/lib/team-permissions";

const stockPermission = stockPermissionForTransactionType(payload.transactionType);
if (!stockPermission) {
  return { ok: false, error: validationServiceError("Unsupported transaction type") };
}
const auth = await authorizeTeamPermission({
  permission: stockPermission,
  teamId: params.teamId,
  requestUserId: params.requestUserId,
});
```

Same mapping for the destination-team authorize on `move`.

Grep `stock:write` and replace remaining references.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/lib/services/stock-transactions.service.test.ts`

Expected: PASS including the old admin `stock_in` case

- [ ] **Step 5: Commit**

```bash
git add src/lib/services/stock-transactions.ts src/lib/permissions.ts src/__tests__/lib/services/stock-transactions.service.test.ts
git commit -m "feat: gate stock in, out, move and adjust on separate permissions"
```

---

### Task 5: Company role CRUD service

**Files:**
- Modify: `src/lib/db/company-roles.ts`
- Create: `src/lib/services/company-roles.ts`
- Modify: `src/lib/errors.ts`
- Modify: `src/lib/services/types.ts`
- Test: `src/__tests__/lib/services/company-roles.service.test.ts`

- [ ] **Step 1: Write the failing tests**

Cover:

1. Admin of a team **with** `companyId` creates `{ name, permissions, qrOnly }` → row exists, list returns it.
2. Duplicate name on same company → 409 `COMPANY_ROLE_NAME_TAKEN`.
3. `qrOnly: true` without `stock:out` → 400 `VALIDATION_ERROR`.
4. Team `companyId: null` → 400 `COMPANY_REQUIRED`.
5. Patch permissions; a member assigned to that id then `authorizeTeamPermission("stock:in")` flips according to the molde (locked type).
6. Delete while a member has `custom_role_id` → 409 `COMPANY_ROLE_IN_USE`.
7. Viewer cannot create (403).

Add error codes + messages:

```ts
COMPANY_REQUIRED: "COMPANY_REQUIRED",
COMPANY_ROLE_NOT_FOUND: "COMPANY_ROLE_NOT_FOUND",
COMPANY_ROLE_IN_USE: "COMPANY_ROLE_IN_USE",
COMPANY_ROLE_NAME_TAKEN: "COMPANY_ROLE_NAME_TAKEN",
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/lib/services/company-roles.service.test.ts`

Expected: FAIL missing module / codes

- [ ] **Step 3: Implement service**

Public functions (all take `teamId` + `requestUserId`):

- `listCompanyRolesForTeam`
- `createCompanyRoleForTeam`
- `updateCompanyRoleForTeam`
- `deleteCompanyRoleForTeam`

Each: `authorizeTeamPermission({ permission: "team:update", ... })`, load team, require `team.companyId`, then db.

DB helpers: `listCompanyRoles(companyId)`, `insertCompanyRole`, `updateCompanyRole`, `deleteCompanyRole`, `countMembersUsingCompanyRole(roleId)`.

Catch unique name constraint → `COMPANY_ROLE_NAME_TAKEN`.

DTO:

```ts
export type CompanyRoleDto = {
  id: number;
  companyId: number;
  name: string;
  permissions: TeamWritePermission[];
  qrOnly: boolean;
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/lib/services/company-roles.service.test.ts src/__tests__/lib/error-utils.test.ts`

Expected: PASS (`error-utils` / `ERROR_MESSAGES` completeness if a test asserts every code)

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/company-roles.ts src/lib/services/company-roles.ts src/lib/services/types.ts src/lib/errors.ts src/__tests__/lib/services/company-roles.service.test.ts
git commit -m "feat: CRUD company roles with locked permission molds"
```

---

### Task 6: Assign custom role and operator overrides

**Files:**
- Modify: `src/lib/db/team-members.ts` (`upsertTeamMember`, `updateTeamMemberRole`, `getTeamMembersWithUsers`)
- Modify: `src/lib/services/users.ts`
- Modify: `src/lib/services/mappers.ts`
- Modify: `src/lib/services/types.ts` (`ManagedUserDto`)
- Modify: `src/lib/permissions.ts` (`isTeamMemberRole`)
- Modify: `src/__tests__/lib/services/users.service.test.ts`

- [ ] **Step 1: Write the failing tests** (append to users.service.test.ts)

```ts
it("assigns a custom company role to a member", async () => { /* POST-like createOrAttach with role custom + customRoleId */ });
it("rejects custom assignment of the last team admin", async () => { /* LAST_ADMIN_CANNOT_BE_REMOVED */ });
it("stores operator permission overrides and lists them", async () => {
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
it("clears overrides when switching operator to custom", async () => { /* permissionOverrides null */ });
it("rejects customRoleId from another company", async () => { /* 400 VALIDATION_ERROR */ });
```

Expand `ManagedUserDto`:

```ts
export type ManagedUserDto = {
  userId: number;
  email: string;
  role: string;
  status: string;
  customRoleId: number | null;
  customRoleName: string | null;
  permissionOverrides: PermissionOverrides | null;
  qrOnly: boolean;
  permissions: TeamPermission[];
};
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/lib/services/users.service.test.ts`

Expected: FAIL payload / DTO fields

- [ ] **Step 3: Implement assignment**

`isTeamMemberRole` includes `"custom"`.

`upsertTeamMember` / `updateTeamMemberRole` accept:

```ts
{
  role: TeamMemberRole;
  customRoleId: number | null;
  permissionOverridesJson: string | null;
}
```

When `role !== "custom"`, force `customRoleId = null`. When `role !== "operator"`, force `permissionOverridesJson = null`.

`createOrAttachTeamMember` / `updateManagedTeamMember`: parse `customRoleId`, verify it belongs to `team.companyId`, last-admin guard when leaving `admin`.

`toManagedUserDto` fills effective fields via `resolveEffectiveTeamAccess` (list query should join `company_roles` for name + permissions json).

Update existing users tests that assert `member.role` only — add the new fields as `null` / defaults so they keep passing.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/lib/services/users.service.test.ts src/__tests__/api/teams/users-route.test.ts src/__tests__/api/teams/users-user-id-route.test.ts`

Expected: PASS. Route tests that mock DTO may need the extra keys in the mock payload.

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/team-members.ts src/lib/services/users.ts src/lib/services/mappers.ts src/lib/services/types.ts src/lib/permissions.ts src/__tests__/lib/services/users.service.test.ts src/__tests__/api/teams/users-route.test.ts src/__tests__/api/teams/users-user-id-route.test.ts
git commit -m "feat: assign custom company roles and operator permission overrides"
```

---

### Task 7: Company roles HTTP routes

**Files:**
- Create: `src/app/api/teams/[id]/company-roles/route.ts`
- Create: `src/app/api/teams/[id]/company-roles/[roleId]/route.ts`
- Test: `src/__tests__/api/teams/company-roles-route.test.ts`

Follow `src/app/api/teams/[id]/users/route.ts`: parse id, `getUserIdFromRequest`, call service, `successResponse` / `serviceErrorResponse`. Mock the service in the route test (same pattern as `users-route.test.ts`).

- [ ] **Step 1: Write failing route tests** — invalid team id 400; GET success; POST body forwarded; PATCH/DELETE parse `roleId`.

- [ ] **Step 2: Run** `npx vitest run src/__tests__/api/teams/company-roles-route.test.ts` — FAIL missing routes.

- [ ] **Step 3: Implement GET/POST on collection, PATCH/DELETE on item.** No `NextResponse.json` in the route. `await request.json()` in try/catch.

- [ ] **Step 4: Run** — PASS

- [ ] **Step 5: Commit** `feat: expose company role CRUD over team API`

---

### Task 8: i18n strings

**Files:**
- Modify: `src/lib/i18n/translations/en.ts`
- Modify: `src/lib/i18n/translations/pt-BR.ts`
- Modify: `src/lib/i18n/translations/fr.ts`

Add under `settings` (all three files, same keys):

```ts
userTypesTitle: /* Tipos de usuário / User types / Types d'utilisateurs */
userTypesHint: /* Admin, operador e visualizador são de fábrica. */
newUserType: /* Novo tipo */
editUserType: /* Editar tipo */
deleteUserType: /* Apagar tipo */
userTypeName: /* Nome */
userTypeNamePlaceholder: /* Ex.: Baixa no QR */
presetQrStockOut: /* Baixa no QR */
permissionItemWrite: /* Cadastro de item */
permissionItemDelete: /* Apagar item */
permissionLocationWrite: /* Localizações */
permissionLocationDelete: /* Apagar localização */
permissionStockIn: /* Entrada */
permissionStockOut: /* Saída */
permissionStockMove: /* Transferência */
permissionStockAdjust: /* Ajuste */
permissionTransactionDelete: /* Apagar transação */
permissionQrOnly: /* Só pelo QR */
permissionQrOnlyHint: /* Esconde o menu; só a tela de Scan. */
userTypeLockedHint: /* Caixinhas só leitura. Mudou o tipo, muda todo mundo nele. */
userTypeInUse: /* Tipo em uso por um membro */
userTypeSaved: /* Tipo salvo */
factoryRoleCannotEdit: /* Papel de fábrica */
```

Under `scan`:

```ts
confirmStockOut: /* Confirmar baixa */
quantityToRemove: /* Quantidade */
stockOutSuccess: /* Baixa registrada */
stockOutEmpty: /* Sem estoque para baixa */
quantityExceedsStock: /* Quantidade maior que o estoque */
```

- [ ] **Step 1:** Typecheck will fail if a key is missing in one locale — add all three together.

- [ ] **Step 2:** `npx tsc --noEmit --pretty false | head` if needed; otherwise tests in Task 10/11 will catch missing keys via the mock `t` objects.

- [ ] **Step 3: Commit** `feat: add i18n copy for company roles and scan stock-out`

No behavior change yet.

---

### Task 9: qrOnly nav gate and TeamLayout

**Files:**
- Create: `src/app/teams/[id]/layout.tsx`
- Create: `src/components/shared/TeamAccessProvider.tsx`
- Modify: `src/components/shared/TeamLayout.tsx`
- Modify: `src/lib/services/team-dashboard.ts` / `toTeamDto` if you attach access on `TeamDto`
- Test: `src/__tests__/components/team-layout-qr-only.test.tsx`
- Test: `src/__tests__/components/qr-only-gate.test.tsx`

- [ ] **Step 1: Failing TeamLayout test**

Do **not** mock `TeamLayout` here. Render it with `qrOnly` true and assert the Entrada / Itens links are absent and Scan is present. Mock `useTranslation` with the real menu labels from pt-BR (`t.menu.stockIn`, `t.menu.scan`, …). Mock `fetchApiResult` for sign-out.

Second test: `qrOnly` false shows stock-in.

Gate test: a small `QrOnlyRedirect` client that `usePathname()` + `router.replace(`/teams/${id}/scan`)` when `qrOnly && !pathname.endsWith("/scan")`.

- [ ] **Step 2: Run** — FAIL because TeamLayout ignores `qrOnly`.

- [ ] **Step 3: Implement**

`TeamLayout` props:

```ts
interface TeamLayoutProps {
  team: { id: number; name: string };
  activeMenuItem?: string;
  qrOnly?: boolean;
  children: React.ReactNode;
}
```

When `qrOnly`, `menuItems` is only the Scan entry.

`TeamAccessProvider` holds `{ qrOnly, permissions, role }` from the server layout.

`layout.tsx`: `requirePageUserId`, `getTeamMemberEffectiveAccess(teamId, userId)` (new thin service wrapping the loader from Task 3). If no membership → `notFound()`. Wrap children with provider + `QrOnlyRedirect`.

Pass `qrOnly` into `TeamLayout` either via context (`useTeamAccess()`) so every page does not need a new prop — **prefer context** so existing `TeamLayout team={team}` call sites keep compiling. `TeamLayout` reads `useTeamAccess()?.qrOnly ?? false` when the optional provider is missing (tests / mocked layout).

- [ ] **Step 4: Run**

`npx vitest run src/__tests__/components/team-layout-qr-only.test.tsx src/__tests__/components/qr-only-gate.test.tsx src/__tests__/app/teams/scan/scan-page-client.test.tsx`

Expected: PASS (scan client still mocks TeamLayout)

- [ ] **Step 5: Commit** `feat: hide team nav and redirect QR-only members to scan`

---

### Task 10: Scan stock-out stepper

**Files:**
- Modify: `src/app/teams/[id]/scan/_components/ScanPageClient.tsx`
- Modify: `src/app/teams/[id]/scan/page.tsx`
- Modify: `src/app/teams/[id]/stock-out/_actions/createStockTransaction.ts` (revalidate `/teams/${teamId}/scan`)
- Modify: `src/__tests__/app/teams/scan/scan-page-client.test.tsx`
- Create: `src/__tests__/app/teams/scan/scan-stock-out.test.tsx`

- [ ] **Step 1: Write the failing tests**

In `scan-stock-out.test.tsx`, render `ScanPageClient` with `qrOnly` true and one looked-up item (drive lookup via mocked `fetchApiResult` returning the item, then type a code and click Lookup — same as existing scan tests).

Assert:

- stepper appears with value 1
- increment disabled at `currentStock`
- decrement disabled at 1
- click `t.scan.confirmStockOut` calls `createStockOutAction` with `{ itemId, quantity: 1, locationId, notes: null }`
- quantity 0 is impossible (button disabled)
- when `qrOnly` is false, confirm button is absent (lookup-only)

Extend the i18n mock in scan tests with the new `scan.*` keys.

- [ ] **Step 2: Run** — FAIL (no confirm button)

- [ ] **Step 3: Implement**

New props: `qrOnly: boolean`.

When `qrOnly && summaryItem`:

- local `quantity` state, reset to 1 when `summaryItem` changes
- clamp 1..`Math.max(1, summaryItem.currentStock ?? 0)`
- if stock is 0, show `t.scan.stockOutEmpty` and disable confirm
- confirm calls `createStockOutAction(team.id, { itemId, quantity, locationId: null, notes: null })`  
  (`locationId` null is valid for stock_out today if the item already has a location — match `StockOutPageClient` payload: it sends `locationId`. Pass `summaryItem` location only if the action requires it; read `createStockOutAction` / parseStockTransactionPayload. If `locationId` is required, add `locationId` to lookup DTO from `item.locationId` in `page.tsx`.)

On success: toast `t.scan.stockOutSuccess`, clear summary, leave camera ready.

`page.tsx` loads access and passes `qrOnly={access.qrOnly}`.

Add `revalidatePath(`/teams/${teamId}/scan`)` next to the existing revalidates in `createStockOutAction`.

- [ ] **Step 4: Run**

`npx vitest run src/__tests__/app/teams/scan/scan-stock-out.test.tsx src/__tests__/app/teams/scan/scan-page-client.test.tsx src/__tests__/app/server-actions.test.ts`

Expected: PASS

- [ ] **Step 5: Commit** `feat: let QR-only members stock out from scan with a quantity stepper`

---

### Task 11: Settings UI for types and member dropdown

**Files:**
- Create: `src/app/teams/[id]/settings/_components/CompanyRolesPanel.tsx`
- Modify: `src/app/teams/[id]/settings/_components/SettingsPageClient.tsx`
- Modify: `src/app/teams/[id]/settings/_types.ts`
- Modify: `src/components/AddUserToTeamsModal.tsx`
- Test: `src/__tests__/app/teams/settings/company-roles-panel.test.tsx`
- Modify: `src/__tests__/app/teams/settings/billing-price-copy.test.ts` only if SettingsPageClient import breaks

- [ ] **Step 1: Failing panel tests** (jsdom)

Mock `fetchApiResult`:

- GET company-roles returns `[]`
- click Novo tipo, click chip `presetQrStockOut`, assert name field and `stock:out` + qr_only checkboxes checked
- save POST `{ name, permissions: ["stock:out"], qrOnly: true }`
- member row: custom selected → checkboxes disabled (`userTypeLockedHint`)
- operator selected → `stock:in` checkbox click PATCHes `permissionOverrides`

Keep `SettingsPageClient` under 500 lines by putting the list/editor in `CompanyRolesPanel`. Hide the panel when `initialTeam.companyId` is null.

`ManagedUserRole` type becomes `ManagedUserDto["role"]`. Dropdown options: factory three + `custom:${id}`.

`AddUserToTeamsModal` receives `companyRoles: { id: number; name: string }[]` and posts `customRoleId` when a custom option is chosen.

- [ ] **Step 2: Run** — FAIL missing panel

- [ ] **Step 3: Implement the panel and wire fetch on the Users tab.** Factory rows are display-only.

- [ ] **Step 4: Run**

`npx vitest run src/__tests__/app/teams/settings/company-roles-panel.test.tsx`

`npm run verify:architecture`

`npm test`

Expected: architecture green, full suite green.

- [ ] **Step 5: Commit** `feat: let team admins create locked user types and assign them`

---

## Self-review

| Spec requirement | Task |
| --- | --- |
| Company-level custom types | 2, 5, 7 |
| Locked mold (member override ignored) | 1, 5.5, 6 |
| Operator per-person uncheck | 1, 6, 11 |
| Factory admin/operator/viewer unchanged | 1, 4 existing tests |
| `stock:in` vs `stock:out` | 3, 4 |
| `qr_only` requires `stock:out` | 1, 5 |
| QR-only nav + URL redirect | 9 |
| Scan stepper starts at 1 | 10 |
| API 403 on stock_in for QR-out type | 4 |
| Cannot delete type in use | 5 |
| Time without company | 5, 11 hide panel |
| Last admin guard | 6 |
| i18n three locales | 8 |
| Forks untouched | all tasks stay in this repo |
| No `stock:write` left | 3–4 grep |
| SettingsPageClient size | 11 split panel |

No TBD. Names (`resolveEffectiveTeamAccess`, `companyRoles`, `permissionOverridesJson`, `qrOnly`) stay stable across tasks.
