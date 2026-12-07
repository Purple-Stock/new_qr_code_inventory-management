"use client";

import { useEffect, useRef, useState } from "react";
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
  const [localOverrides, setLocalOverrides] = useState<PermissionOverrides>(
    () => member.permissionOverrides ?? {}
  );
  const overridesRef = useRef(localOverrides);
  const patchGenerationRef = useRef(0);

  // Reset on member switch only — a stale PATCH must not clobber optimistic overrides via props.
  useEffect(() => {
    const next = member.permissionOverrides ?? {};
    overridesRef.current = next;
    setLocalOverrides(next);
    patchGenerationRef.current += 1;
  }, [member.userId]);

  const applyLocalOverrides = (next: PermissionOverrides) => {
    overridesRef.current = next;
    setLocalOverrides(next);
  };

  const patchAssignment = async (body: AssignmentBody) => {
    const requestId = ++patchGenerationRef.current;
    const parsed = await fetchApiJsonResult<{ member: ManagedUser }>(
      `/api/teams/${teamId}/users/${member.userId}`,
      {
        method: "PATCH",
        body,
        fallbackError: t.settings.couldNotUpdateRole,
      }
    );
    if (requestId !== patchGenerationRef.current) return;
    if (!parsed.ok) {
      toast({
        title: t.common.error,
        description: t.settings.couldNotUpdateRole,
        variant: "destructive",
      });
      return;
    }
    applyLocalOverrides(parsed.data.member.permissionOverrides ?? {});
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
    const permissionOverrides = withOverride(
      overridesRef.current,
      permission,
      next
    );
    applyLocalOverrides(permissionOverrides);
    void patchAssignment({
      role: "operator",
      permissionOverrides,
    });
  };

  const handleToggleQrOnly = (next: boolean) => {
    if (disabled || !isOperator) return;
    const permissionOverrides = withOverride(
      overridesRef.current,
      "qr_only",
      next
    );
    applyLocalOverrides(permissionOverrides);
    void patchAssignment({
      role: "operator",
      permissionOverrides,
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
          selectedPermissions={operatorSelectedPermissions(localOverrides)}
          qrOnly={localOverrides.qr_only === true}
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

function withOverride(
  current: PermissionOverrides,
  key: TeamWritePermission | "qr_only",
  next: boolean
): PermissionOverrides {
  return { ...current, [key]: next };
}

function operatorSelectedPermissions(
  overrides: PermissionOverrides
): TeamWritePermission[] {
  return TEAM_WRITE_PERMISSIONS.filter((permission) => overrides[permission] !== false);
}
