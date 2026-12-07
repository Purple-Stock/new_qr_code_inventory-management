// @vitest-environment jsdom

import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { fetchApiJsonResult, fetchApiResult } from "@/lib/api-client";
import { TEAM_WRITE_PERMISSIONS } from "@/lib/team-permissions";
import type { ManagedUser } from "@/app/teams/[id]/settings/_types";
import {
  CompanyRolesPanel,
  CompanyRolesSection,
} from "@/app/teams/[id]/settings/_components/CompanyRolesPanel";
import { MemberRoleEditor } from "@/app/teams/[id]/settings/_components/MemberRoleEditor";
import { AddUserToTeamsModal } from "@/components/AddUserToTeamsModal";

const toastSpy = vi.fn();

vi.mock("@/lib/api-client", () => ({
  fetchApiResult: vi.fn(),
  fetchApiJsonResult: vi.fn(),
}));

vi.mock("@/components/ui/use-toast-simple", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/lib/i18n", async () => {
  const { en } = await import("@/lib/i18n/translations/en");
  return {
    useTranslation: () => ({
      language: "en",
      setLanguage: vi.fn(),
      t: en,
    }),
  };
});

const mockedFetchApiResult = vi.mocked(fetchApiResult);
const mockedFetchApiJsonResult = vi.mocked(fetchApiJsonResult);

const TEAM_ID = 7;

function okResult<T>(data: T, status = 200) {
  return { ok: true as const, data, status };
}

function mockEmptyRolesGet() {
  mockedFetchApiResult.mockResolvedValue(okResult({ roles: [] }));
}

function savedQrRole() {
  return {
    id: 9,
    companyId: 1,
    name: "QR stock-out",
    permissions: ["stock:out"] as const,
    qrOnly: true,
  };
}

function operatorMember(): ManagedUser {
  return {
    userId: 3,
    email: "op@acme.com",
    role: "operator",
    status: "active",
    customRoleId: null,
    customRoleName: null,
    permissionOverrides: null,
    qrOnly: false,
    permissions: [...TEAM_WRITE_PERMISSIONS],
  };
}

function customMember(): ManagedUser {
  return {
    userId: 4,
    email: "qr@acme.com",
    role: "custom",
    status: "active",
    customRoleId: 9,
    customRoleName: "QR stock-out",
    permissionOverrides: null,
    qrOnly: true,
    permissions: ["stock:out"],
  };
}

function jsonCallMatching(
  url: string,
  method: string
): { url: unknown; init: { method?: string; body?: unknown } | undefined } | undefined {
  const match = mockedFetchApiJsonResult.mock.calls.find(([calledUrl, init]) => {
    return (
      String(calledUrl) === url &&
      (init as { method?: string } | undefined)?.method === method
    );
  });
  if (!match) return undefined;
  return { url: match[0], init: match[1] as { method?: string; body?: unknown } };
}

describe("CompanyRolesPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEmptyRolesGet();
    mockedFetchApiJsonResult.mockResolvedValue(
      okResult({ role: savedQrRole() }, 201)
    );
  });

  it("fetches company roles and still shows factory rows plus New type", async () => {
    render(<CompanyRolesPanel teamId={TEAM_ID} />);

    expect(screen.getByText("User types")).toBeInTheDocument();
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText("Operator")).toBeInTheDocument();
    expect(screen.getByText("Viewer")).toBeInTheDocument();
    expect(screen.getAllByText("Built-in role")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "New type" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(
        mockedFetchApiResult.mock.calls.some(
          ([url]) => String(url) === `/api/teams/${TEAM_ID}/company-roles`
        )
      ).toBe(true);
    });
  });

  it("applies the QR stock-out preset and POSTs the locked type", async () => {
    render(<CompanyRolesPanel teamId={TEAM_ID} />);

    fireEvent.click(screen.getByRole("button", { name: "New type" }));
    fireEvent.click(screen.getByRole("button", { name: "QR stock-out" }));

    expect(screen.getByLabelText("Name")).toHaveValue("QR stock-out");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "Stock out" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "QR only" })).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(
        jsonCallMatching(`/api/teams/${TEAM_ID}/company-roles`, "POST")?.init?.body
      ).toEqual({
        name: "QR stock-out",
        permissions: ["stock:out"],
        qrOnly: true,
      });
    });
  });

  it("disables Save until the user type name is 2–40 characters", async () => {
    render(<CompanyRolesPanel teamId={TEAM_ID} />);

    fireEvent.click(screen.getByRole("button", { name: "New type" }));
    await waitFor(() => {
      expect(mockedFetchApiResult).toHaveBeenCalled();
    });

    const name = screen.getByLabelText("Name");
    const save = () => screen.getByRole("button", { name: "Save" });

    expect(name).toHaveAttribute("maxLength", "40");
    expect(save()).toBeDisabled();

    fireEvent.change(name, { target: { value: "A" } });
    expect(save()).toBeDisabled();

    fireEvent.change(name, { target: { value: "  A  " } });
    expect(save()).toBeDisabled();

    fireEvent.change(name, { target: { value: "QR" } });
    expect(save()).toBeEnabled();
  });
});

describe("CompanyRolesSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEmptyRolesGet();
  });

  it("does not render the panel when companyId is null", () => {
    const { container } = render(
      <CompanyRolesSection companyId={null} teamId={TEAM_ID} />
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText("User types")).not.toBeInTheDocument();
    expect(mockedFetchApiResult).not.toHaveBeenCalled();
  });

  it("renders the panel when the team has a company", async () => {
    render(<CompanyRolesSection companyId={1} teamId={TEAM_ID} />);

    expect(screen.getByText("User types")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockedFetchApiResult).toHaveBeenCalled();
    });
  });
});

describe("MemberRoleEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedFetchApiJsonResult.mockResolvedValue(
      okResult({
        member: {
          ...operatorMember(),
          permissionOverrides: { "stock:in": false },
        },
      })
    );
  });

  it("locks permission checkboxes for a custom type and does not PATCH on click", async () => {
    render(
      <MemberRoleEditor
        teamId={TEAM_ID}
        member={customMember()}
        companyRoles={[{ id: 9, name: "QR stock-out" }]}
      />
    );

    expect(
      screen.getByText(
        "Checkboxes are read-only. Changing the type changes everyone on it."
      )
    ).toBeInTheDocument();

    const stockIn = screen.getByRole("checkbox", { name: "Stock in" });
    const stockOut = screen.getByRole("checkbox", { name: "Stock out" });
    expect(stockIn).toBeDisabled();
    expect(stockOut).toBeDisabled();
    expect(stockOut).toBeChecked();

    fireEvent.click(stockIn);

    await waitFor(() => {
      expect(mockedFetchApiJsonResult).not.toHaveBeenCalled();
    });
  });

  it("PATCHes operator permissionOverrides when Stock in is unchecked", async () => {
    render(
      <MemberRoleEditor
        teamId={TEAM_ID}
        member={operatorMember()}
        companyRoles={[{ id: 9, name: "QR stock-out" }]}
      />
    );

    const stockIn = screen.getByRole("checkbox", { name: "Stock in" });
    expect(stockIn).toBeEnabled();
    expect(stockIn).toBeChecked();

    fireEvent.click(stockIn);

    await waitFor(() => {
      const body = jsonCallMatching(
        `/api/teams/${TEAM_ID}/users/3`,
        "PATCH"
      )?.init?.body;
      expect(body).toEqual({
        role: "operator",
        permissionOverrides: { "stock:in": false },
      });
    });
  });

  it("PATCHes both operator overrides when Stock in and Stock out are unchecked before the first PATCH returns", async () => {
    let resolveFirst: (value: {
      ok: true;
      data: { member: ManagedUser };
      status: number;
    }) => void = () => {};
    const firstPatch = new Promise<{
      ok: true;
      data: { member: ManagedUser };
      status: number;
    }>((resolve) => {
      resolveFirst = resolve;
    });
    mockedFetchApiJsonResult.mockImplementationOnce(() => firstPatch);

    render(
      <MemberRoleEditor
        teamId={TEAM_ID}
        member={operatorMember()}
        companyRoles={[{ id: 9, name: "QR stock-out" }]}
      />
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Stock in" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Stock out" }));

    await waitFor(() => {
      const bodies = mockedFetchApiJsonResult.mock.calls.map(
        ([, init]) => (init as { body?: unknown } | undefined)?.body
      );
      expect(bodies).toContainEqual({
        role: "operator",
        permissionOverrides: {
          "stock:in": false,
          "stock:out": false,
        },
      });
    });

    resolveFirst(
      okResult({
        member: {
          ...operatorMember(),
          permissionOverrides: { "stock:in": false },
        },
      })
    );
  });
});

describe("AddUserToTeamsModal custom roles", () => {
  it("submits customRoleId when a company custom type is selected", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <AddUserToTeamsModal
        isOpen
        isSaving={false}
        teams={[{ id: TEAM_ID, name: "Warehouse" }]}
        companyRoles={[{ id: 9, name: "QR stock-out" }]}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />
    );

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "new.user@company.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret1" },
    });
    fireEvent.change(screen.getByLabelText("Default Team Role"), {
      target: { value: "custom:9" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create & Add" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        email: "new.user@company.com",
        password: "secret1",
        role: "custom",
        customRoleId: 9,
        teamIds: [TEAM_ID],
      });
    });
  });
});
