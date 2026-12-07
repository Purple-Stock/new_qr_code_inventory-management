"use client";

import { fetchApiJsonResult } from "@/lib/api-client";
import { useToast } from "@/components/ui/use-toast-simple";
import { useTranslation } from "@/lib/i18n";
import {
  TEAM_WRITE_PERMISSIONS,
  type PermissionOverrides,
  type TeamWritePermission,
} from "@/lib/team-permissions";
import type { ManagedUser } from "../_types";
import type { CompanyRoleOption } from "./CompanyRolesPanel";
import { PermissionBoxes } from "./permissionBoxes";

type MemberRoleEditorProps = {
  teamId: number;
  member: ManagedUser;
  companyRoles: CompanyRoleOption[];
  disabled?: boolean;
  onUpdated?: (member: ManagedUser) => void;
};

type AssignmentBody =
  | { role: "admin" | "operator" | "viewer"; permissionOverrides?: PermissionOverrides }
  | { role: "custom"; customRoleId: number };

export function MemberRoleEditor({
  teamId,
  member,
  companyRoles,
  disabled = false,
  onUpdated,
}: MemberRoleEditorProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const selectValue = currentSelectValue(member);
  const roleOptions = roleSelectOptions(companyRoles, member);
  const isCustom = member.role === "custom";
  const isOperator = member.role === "operator";

  const patchAssignment = async (body: AssignmentBody) => {
    const parsed = await fetchApiJsonResult<{ member: ManagedUser }>(
      `/api/teams/${teamId}/users/${member.userId}`,
      {
        method: "PATCH",
        body,
        fallbackError: t.settings.couldNotUpdateRole,
      }
    );
    if (!parsed.ok) {
      toast({
        title: t.common.error,
        description: t.settings.couldNotUpdateRole,
        variant: "destructive",
      });
      return;
    }
    onUpdated?.(parsed.data.member);
    toast({
      title: t.common.success,
      description: t.settings.roleUpdatedSuccessfully,
    });
  };

  const handleRoleChange = (value: string) => {
    if (disabled) return;
    void patchAssignment(assignmentFromSelectValue(value));
  };

  const handleTogglePermission = (
    permission: TeamWritePermission,
    next: boolean
  ) => {
    if (disabled || !isOperator) return;
    void patchAssignment({
      role: "operator",
      permissionOverrides: {
        ...(member.permissionOverrides ?? {}),
        [permission]: next,
      },
    });
  };

  const handleToggleQrOnly = (next: boolean) => {
    if (disabled || !isOperator) return;
    void patchAssignment({
      role: "operator",
      permissionOverrides: {
        ...(member.permissionOverrides ?? {}),
        qr_only: next,
      },
    });
  };

  return (
    <div className="flex flex-col items-stretch gap-2 min-w-[12rem]">
      <select
        value={selectValue}
        onChange={(event) => handleRoleChange(event.target.value)}
        disabled={disabled}
        className="h-10 rounded-md border border-hairline px-3 text-sm disabled:bg-raised disabled:text-ink-3"
      >
        <option value="admin">{t.settings.roleAdmin}</option>
        <option value="operator">{t.settings.roleOperator}</option>
        <option value="viewer">{t.settings.roleViewer}</option>
        {roleOptions.map((role) => (
          <option key={role.id} value={`custom:${role.id}`}>
            {role.name}
          </option>
        ))}
      </select>

      {isOperator ? (
        <PermissionBoxes
          selectedPermissions={operatorSelectedPermissions(member)}
          qrOnly={member.permissionOverrides?.qr_only === true}
          disabled={disabled}
          onTogglePermission={handleTogglePermission}
          onToggleQrOnly={handleToggleQrOnly}
        />
      ) : null}

      {isCustom ? (
        <>
          <PermissionBoxes
            selectedPermissions={member.permissions}
            qrOnly={member.qrOnly}
            disabled
          />
          <p className="text-xs text-ink-3">{t.settings.userTypeLockedHint}</p>
        </>
      ) : null}
    </div>
  );
}

function currentSelectValue(member: ManagedUser): string {
  if (member.role === "custom" && member.customRoleId != null) {
    return `custom:${member.customRoleId}`;
  }
  return member.role;
}

function roleSelectOptions(
  companyRoles: CompanyRoleOption[],
  member: ManagedUser
): CompanyRoleOption[] {
  if (
    member.role !== "custom" ||
    member.customRoleId == null ||
    companyRoles.some((role) => role.id === member.customRoleId)
  ) {
    return companyRoles;
  }
  return [
    ...companyRoles,
    {
      id: member.customRoleId,
      name: member.customRoleName ?? `custom:${member.customRoleId}`,
    },
  ];
}

function assignmentFromSelectValue(value: string): AssignmentBody {
  if (value.startsWith("custom:")) {
    return { role: "custom", customRoleId: Number(value.slice("custom:".length)) };
  }
  if (value === "admin" || value === "operator" || value === "viewer") {
    return { role: value };
  }
  return { role: "viewer" };
}

function operatorSelectedPermissions(member: ManagedUser): TeamWritePermission[] {
  const overrides = member.permissionOverrides ?? {};
  return TEAM_WRITE_PERMISSIONS.filter((permission) => overrides[permission] !== false);
}
