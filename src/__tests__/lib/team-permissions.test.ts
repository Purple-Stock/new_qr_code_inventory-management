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
