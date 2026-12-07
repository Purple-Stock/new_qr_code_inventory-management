import { vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/teams/[id]/company-roles/route";
import { DELETE, PATCH } from "@/app/api/teams/[id]/company-roles/[roleId]/route";
import { ERROR_CODES } from "@/lib/errors";

vi.mock("@/lib/services/company-roles", () => ({
  createCompanyRoleForTeam: vi.fn(),
  deleteCompanyRoleForTeam: vi.fn(),
  listCompanyRolesForTeam: vi.fn(),
  updateCompanyRoleForTeam: vi.fn(),
}));

vi.mock("@/lib/permissions", () => ({
  getUserIdFromRequest: vi.fn(),
}));

import {
  createCompanyRoleForTeam,
  deleteCompanyRoleForTeam,
  listCompanyRolesForTeam,
  updateCompanyRoleForTeam,
} from "@/lib/services/company-roles";
import { getUserIdFromRequest } from "@/lib/permissions";

const mockedCreateCompanyRoleForTeam = vi.mocked(createCompanyRoleForTeam);
const mockedDeleteCompanyRoleForTeam = vi.mocked(deleteCompanyRoleForTeam);
const mockedListCompanyRolesForTeam = vi.mocked(listCompanyRolesForTeam);
const mockedUpdateCompanyRoleForTeam = vi.mocked(updateCompanyRoleForTeam);
const mockedGetUserIdFromRequest = vi.mocked(getUserIdFromRequest);

const patioRole = {
  id: 7,
  companyId: 3,
  name: "Patio",
  permissions: ["stock:out"],
  qrOnly: true,
};

const patioPayload = {
  name: "Patio",
  permissions: ["stock:out"],
  qrOnly: true,
};

describe("/api/teams/[id]/company-roles route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetUserIdFromRequest.mockReturnValue(21);
  });

  describe("GET", () => {
    it("returns 400 when team id is invalid", async () => {
      const response = await GET(
        new NextRequest("http://localhost:3000/api/teams/abc/company-roles"),
        { params: Promise.resolve({ id: "abc" }) }
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INVALID_TEAM_ID,
        error: "Invalid team ID",
      });
      expect(mockedListCompanyRolesForTeam).not.toHaveBeenCalled();
    });

    it("returns { roles } when service succeeds", async () => {
      mockedListCompanyRolesForTeam.mockResolvedValue({
        ok: true,
        data: { roles: [patioRole] },
      });

      const request = new NextRequest("http://localhost:3000/api/teams/12/company-roles");
      const response = await GET(request, {
        params: Promise.resolve({ id: "12" }),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ roles: [patioRole] });
      expect(mockedListCompanyRolesForTeam).toHaveBeenCalledWith({
        teamId: 12,
        requestUserId: 21,
      });
      expect(mockedGetUserIdFromRequest).toHaveBeenCalledWith(request);
    });

    it("maps service errors to response", async () => {
      mockedListCompanyRolesForTeam.mockResolvedValue({
        ok: false,
        error: {
          status: 403,
          errorCode: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
          error: "Insufficient permissions",
        },
      });

      const response = await GET(
        new NextRequest("http://localhost:3000/api/teams/12/company-roles"),
        { params: Promise.resolve({ id: "12" }) }
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
        error: "Insufficient permissions",
      });
    });

    it("returns internal error when listing throws", async () => {
      mockedListCompanyRolesForTeam.mockRejectedValue(new Error("db down"));

      const response = await GET(
        new NextRequest("http://localhost:3000/api/teams/12/company-roles"),
        { params: Promise.resolve({ id: "12" }) }
      );

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INTERNAL_ERROR,
        error: "An error occurred while listing company roles",
      });
    });
  });

  describe("POST", () => {
    it("returns 400 when team id is invalid", async () => {
      const request = new NextRequest("http://localhost:3000/api/teams/abc/company-roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patioPayload),
      });

      const response = await POST(request, {
        params: Promise.resolve({ id: "abc" }),
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INVALID_TEAM_ID,
        error: "Invalid team ID",
      });
      expect(mockedCreateCompanyRoleForTeam).not.toHaveBeenCalled();
    });

    it("forwards body to createCompanyRoleForTeam and returns 201", async () => {
      mockedCreateCompanyRoleForTeam.mockResolvedValue({
        ok: true,
        data: { role: patioRole },
      });

      const request = new NextRequest("http://localhost:3000/api/teams/12/company-roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patioPayload),
      });

      const response = await POST(request, {
        params: Promise.resolve({ id: "12" }),
      });

      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ role: patioRole });
      expect(mockedCreateCompanyRoleForTeam).toHaveBeenCalledWith({
        teamId: 12,
        requestUserId: 21,
        payload: patioPayload,
      });
    });

    it("maps service errors to response", async () => {
      mockedCreateCompanyRoleForTeam.mockResolvedValue({
        ok: false,
        error: {
          status: 409,
          errorCode: ERROR_CODES.COMPANY_ROLE_NAME_TAKEN,
          error: "Company role name already taken",
        },
      });

      const request = new NextRequest("http://localhost:3000/api/teams/12/company-roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patioPayload),
      });

      const response = await POST(request, {
        params: Promise.resolve({ id: "12" }),
      });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.COMPANY_ROLE_NAME_TAKEN,
        error: "Company role name already taken",
      });
    });

    it("returns internal error for malformed json body", async () => {
      const request = new NextRequest("http://localhost:3000/api/teams/12/company-roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{invalid",
      });

      const response = await POST(request, {
        params: Promise.resolve({ id: "12" }),
      });

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INTERNAL_ERROR,
        error: "An error occurred while creating the company role",
      });
      expect(mockedCreateCompanyRoleForTeam).not.toHaveBeenCalled();
    });
  });
});

describe("/api/teams/[id]/company-roles/[roleId] route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetUserIdFromRequest.mockReturnValue(21);
  });

  describe("PATCH", () => {
    it("returns 400 when team id is invalid", async () => {
      const request = new NextRequest(
        "http://localhost:3000/api/teams/abc/company-roles/7",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patioPayload),
        }
      );

      const response = await PATCH(request, {
        params: Promise.resolve({ id: "abc", roleId: "7" }),
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INVALID_TEAM_ID,
        error: "Invalid team ID",
      });
      expect(mockedUpdateCompanyRoleForTeam).not.toHaveBeenCalled();
    });

    it("returns 400 when roleId is invalid", async () => {
      const request = new NextRequest(
        "http://localhost:3000/api/teams/12/company-roles/xyz",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patioPayload),
        }
      );

      const response = await PATCH(request, {
        params: Promise.resolve({ id: "12", roleId: "xyz" }),
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.VALIDATION_ERROR,
        error: "Invalid role ID",
      });
      expect(mockedUpdateCompanyRoleForTeam).not.toHaveBeenCalled();
    });

    it("forwards body to updateCompanyRoleForTeam and returns { role }", async () => {
      mockedUpdateCompanyRoleForTeam.mockResolvedValue({
        ok: true,
        data: { role: patioRole },
      });

      const request = new NextRequest(
        "http://localhost:3000/api/teams/12/company-roles/7",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patioPayload),
        }
      );

      const response = await PATCH(request, {
        params: Promise.resolve({ id: "12", roleId: "7" }),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ role: patioRole });
      expect(mockedUpdateCompanyRoleForTeam).toHaveBeenCalledWith({
        teamId: 12,
        roleId: 7,
        requestUserId: 21,
        payload: patioPayload,
      });
      expect(mockedGetUserIdFromRequest).toHaveBeenCalledWith(request);
    });

    it("maps service errors to response", async () => {
      mockedUpdateCompanyRoleForTeam.mockResolvedValue({
        ok: false,
        error: {
          status: 404,
          errorCode: ERROR_CODES.COMPANY_ROLE_NOT_FOUND,
          error: "Company role not found",
        },
      });

      const response = await PATCH(
        new NextRequest("http://localhost:3000/api/teams/12/company-roles/7", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patioPayload),
        }),
        { params: Promise.resolve({ id: "12", roleId: "7" }) }
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.COMPANY_ROLE_NOT_FOUND,
        error: "Company role not found",
      });
    });

    it("returns internal error for malformed json body", async () => {
      const request = new NextRequest(
        "http://localhost:3000/api/teams/12/company-roles/7",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: "{invalid",
        }
      );

      const response = await PATCH(request, {
        params: Promise.resolve({ id: "12", roleId: "7" }),
      });

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INTERNAL_ERROR,
        error: "An error occurred while updating the company role",
      });
      expect(mockedUpdateCompanyRoleForTeam).not.toHaveBeenCalled();
    });
  });

  describe("DELETE", () => {
    it("returns 400 when team id is invalid", async () => {
      const response = await DELETE(
        new NextRequest("http://localhost:3000/api/teams/abc/company-roles/7", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "abc", roleId: "7" }) }
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.INVALID_TEAM_ID,
        error: "Invalid team ID",
      });
      expect(mockedDeleteCompanyRoleForTeam).not.toHaveBeenCalled();
    });

    it("returns 400 when roleId is invalid", async () => {
      const response = await DELETE(
        new NextRequest("http://localhost:3000/api/teams/12/company-roles/xyz", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "12", roleId: "xyz" }) }
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.VALIDATION_ERROR,
        error: "Invalid role ID",
      });
      expect(mockedDeleteCompanyRoleForTeam).not.toHaveBeenCalled();
    });

    it("deletes the company role and returns { ok: true }", async () => {
      mockedDeleteCompanyRoleForTeam.mockResolvedValue({
        ok: true,
        data: null,
      });

      const request = new NextRequest(
        "http://localhost:3000/api/teams/12/company-roles/7",
        { method: "DELETE" }
      );

      const response = await DELETE(request, {
        params: Promise.resolve({ id: "12", roleId: "7" }),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(mockedDeleteCompanyRoleForTeam).toHaveBeenCalledWith({
        teamId: 12,
        roleId: 7,
        requestUserId: 21,
      });
      expect(mockedGetUserIdFromRequest).toHaveBeenCalledWith(request);
    });

    it("maps COMPANY_ROLE_IN_USE via serviceErrorResponse", async () => {
      mockedDeleteCompanyRoleForTeam.mockResolvedValue({
        ok: false,
        error: {
          status: 409,
          errorCode: ERROR_CODES.COMPANY_ROLE_IN_USE,
          error: "Company role is in use",
        },
      });

      const response = await DELETE(
        new NextRequest("http://localhost:3000/api/teams/12/company-roles/7", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "12", roleId: "7" }) }
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        errorCode: ERROR_CODES.COMPANY_ROLE_IN_USE,
        error: "Company role is in use",
      });
    });
  });
});
