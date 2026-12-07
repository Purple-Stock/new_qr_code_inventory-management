import { describe, expect, it } from "vitest";
import { faker } from "@faker-js/faker";
import type { TeamMemberRole } from "@/db/schema";
import {
  ADMIN_TEAM_PERMISSIONS,
  OPERATOR_TEAM_PERMISSIONS,
  QR_ONLY_STOCK_OUT_PRESET,
  hasTeamPermission,
  parseStoredWritePermissions,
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

  it("returns null for count transactions", () => {
    expect(stockPermissionForTransactionType("count")).toBeNull();
  });

  it("fails closed for unknown roles instead of treating them as operators", () => {
    const access = resolveEffectiveTeamAccess({
      role: "typo" as TeamMemberRole,
      customRole: null,
      permissionOverrides: { "stock:in": true, qr_only: true },
    });
    expect(access.permissions).toEqual([]);
    expect(access.qrOnly).toBe(false);
    expect(access.customRoleId).toBeNull();
    expect(hasTeamPermission(access, "stock:in")).toBe(false);
  });

  it("gives custom with a missing mold no permissions", () => {
    const access = resolveEffectiveTeamAccess({
      role: "custom",
      customRole: null,
      permissionOverrides: { "stock:in": true, qr_only: true },
    });
    expect(access.permissions).toEqual([]);
    expect(access.qrOnly).toBe(false);
    expect(access.customRoleId).toBeNull();
  });

  it("changes effective access when the same custom mold is updated", () => {
    const customId = faker.number.int({ min: 1, max: 99 });
    const before = resolveEffectiveTeamAccess({
      role: "custom",
      customRole: {
        id: customId,
        permissions: ["stock:out"],
        qrOnly: true,
      },
      permissionOverrides: null,
    });
    const after = resolveEffectiveTeamAccess({
      role: "custom",
      customRole: {
        id: customId,
        permissions: ["stock:in", "item:write"],
        qrOnly: false,
      },
      permissionOverrides: null,
    });
    expect(before.customRoleId).toBe(customId);
    expect(before.permissions).toEqual(["stock:out"]);
    expect(before.qrOnly).toBe(true);
    expect(after.customRoleId).toBe(customId);
    expect(after.permissions).toEqual(["stock:in", "item:write"]);
    expect(after.qrOnly).toBe(false);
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

  it("rejects a non-array permissions payload", () => {
    const result = validateCustomRolePayload({
      name: "Patio",
      permissions: "stock:out",
      qrOnly: false,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects role names that are too short or too long", () => {
    const tooShort = validateCustomRolePayload({
      name: faker.string.alpha({ length: 1 }),
      permissions: ["stock:out"],
      qrOnly: false,
    });
    const tooLong = validateCustomRolePayload({
      name: faker.string.alpha({ length: 41 }),
      permissions: ["stock:out"],
      qrOnly: false,
    });
    expect(tooShort.ok).toBe(false);
    expect(tooLong.ok).toBe(false);
  });

  it("exposes the Baixa no QR preset", () => {
    expect(QR_ONLY_STOCK_OUT_PRESET).toEqual({
      permissions: ["stock:out"],
      qrOnly: true,
    });
  });
});

describe("parseStoredWritePermissions", () => {
  it("returns write keys and strips team admin keys", () => {
    expect(
      parseStoredWritePermissions(JSON.stringify(["stock:out", "team:delete"]))
    ).toEqual(["stock:out"]);
  });

  it("returns null for invalid JSON or a non-array", () => {
    expect(parseStoredWritePermissions("{")).toBeNull();
    expect(
      parseStoredWritePermissions(JSON.stringify({ "stock:out": true }))
    ).toBeNull();
  });

  it("returns an empty array for an empty JSON array", () => {
    expect(parseStoredWritePermissions("[]")).toEqual([]);
  });
});
