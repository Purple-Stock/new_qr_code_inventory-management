import { beforeEach, describe, expect, it, vi } from "vitest";
import { authorizeTeamAccess } from "@/lib/permissions";
import { getTeamMemberEffectiveAccess } from "@/lib/services/team-access";
import type { EffectiveTeamAccess } from "@/lib/team-permissions";

vi.mock("@/lib/permissions", () => ({
  authorizeTeamAccess: vi.fn(),
}));

const mockAuthorizeTeamAccess = authorizeTeamAccess as vi.MockedFunction<
  typeof authorizeTeamAccess
>;

const qrOnlyAccess: EffectiveTeamAccess = {
  role: "custom",
  customRoleId: 3,
  qrOnly: true,
  permissions: ["stock:out"],
};

describe("team-access service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns effective access when membership is authorized", async () => {
    mockAuthorizeTeamAccess.mockResolvedValue({
      ok: true,
      team: {} as never,
      user: {} as never,
      teamRole: "custom",
      access: qrOnlyAccess,
    });

    const result = await getTeamMemberEffectiveAccess(7, 11);

    expect(mockAuthorizeTeamAccess).toHaveBeenCalledWith({
      teamId: 7,
      requestUserId: 11,
    });
    expect(result).toEqual(qrOnlyAccess);
    expect(result?.qrOnly).toBe(true);
    expect(result?.permissions).toEqual(["stock:out"]);
  });

  it("returns null when there is no membership", async () => {
    mockAuthorizeTeamAccess.mockResolvedValue({
      ok: false,
      status: 403,
      error: "Forbidden",
    });

    expect(await getTeamMemberEffectiveAccess(7, 11)).toBeNull();
  });

  it("returns null when access is forbidden or missing", async () => {
    mockAuthorizeTeamAccess.mockResolvedValue({
      ok: false,
      status: 404,
      error: "Team not found",
    });

    expect(await getTeamMemberEffectiveAccess(7, 11)).toBeNull();
  });
});
