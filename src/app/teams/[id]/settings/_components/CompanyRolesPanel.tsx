"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast-simple";
import { fetchApiJsonResult, fetchApiResult } from "@/lib/api-client";
import { ERROR_CODES } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import type { CompanyRoleDto } from "@/lib/services/types";
import {
  QR_ONLY_STOCK_OUT_PRESET,
  type TeamWritePermission,
} from "@/lib/team-permissions";
import { PermissionBoxes } from "./permissionBoxes";

export type CompanyRoleOption = { id: number; name: string };

type CompanyRolesPanelProps = {
  teamId: number;
  onRolesChange?: (roles: CompanyRoleOption[]) => void;
};

type CompanyRolesSectionProps = CompanyRolesPanelProps & {
  companyId: number | null;
};

type RoleEditor = {
  roleId: number | null;
  name: string;
  permissions: TeamWritePermission[];
  qrOnly: boolean;
};

const EMPTY_EDITOR: RoleEditor = {
  roleId: null,
  name: "",
  permissions: [],
  qrOnly: false,
};

const FACTORY_ROLES = ["admin", "operator", "viewer"] as const;

export function CompanyRolesSection({
  companyId,
  teamId,
  onRolesChange,
}: CompanyRolesSectionProps) {
  if (companyId == null) return null;
  return <CompanyRolesPanel teamId={teamId} onRolesChange={onRolesChange} />;
}

export function CompanyRolesPanel({
  teamId,
  onRolesChange,
}: CompanyRolesPanelProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const onRolesChangeRef = useRef(onRolesChange);
  onRolesChangeRef.current = onRolesChange;

  const [roles, setRoles] = useState<CompanyRoleDto[]>([]);
  const [editor, setEditor] = useState<RoleEditor | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadRoles() {
      const parsed = await fetchApiResult<{ roles: CompanyRoleDto[] }>(
        `/api/teams/${teamId}/company-roles`,
        { fallbackError: t.common.somethingWentWrong }
      );
      if (cancelled) return;
      if (!parsed.ok) {
        toast({
          title: t.common.error,
          description: parsed.error.error,
          variant: "destructive",
        });
        return;
      }
      applyRoles(parsed.data.roles ?? [], setRoles, onRolesChangeRef.current);
    }

    void loadRoles();
    return () => {
      cancelled = true;
    };
  }, [teamId, t.common.error, t.common.somethingWentWrong, toast]);

  const applyQrPreset = () => {
    setEditor((current) => ({
      ...(current ?? EMPTY_EDITOR),
      name: t.settings.presetQrStockOut,
      permissions: [...QR_ONLY_STOCK_OUT_PRESET.permissions],
      qrOnly: QR_ONLY_STOCK_OUT_PRESET.qrOnly,
    }));
  };

  const handleTogglePermission = (
    permission: TeamWritePermission,
    next: boolean
  ) => {
    setEditor((current) =>
      current ? withToggledPermission(current, permission, next) : current
    );
  };

  const handleToggleQrOnly = (next: boolean) => {
    setEditor((current) =>
      current ? withToggledQrOnly(current, next) : current
    );
  };

  const handleSave = async () => {
    if (!editor) return;
    const payload = savePayload(editor);
    if (!payload) {
      toast({
        title: t.common.error,
        description: t.settings.userTypeNameLength,
        variant: "destructive",
      });
      return;
    }

    setIsSaving(true);
    try {
      const parsed = await fetchApiJsonResult<{ role: CompanyRoleDto }>(
        editor.roleId
          ? `/api/teams/${teamId}/company-roles/${editor.roleId}`
          : `/api/teams/${teamId}/company-roles`,
        {
          method: editor.roleId ? "PATCH" : "POST",
          body: payload,
          fallbackError: t.common.somethingWentWrong,
        }
      );
      if (!parsed.ok) {
        toast({
          title: t.common.error,
          description: parsed.error.error,
          variant: "destructive",
        });
        return;
      }
      const nextRoles = upsertRole(roles, parsed.data.role);
      applyRoles(nextRoles, setRoles, onRolesChangeRef.current);
      setEditor(null);
      toast({
        title: t.common.success,
        description: t.settings.userTypeSaved,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (role: CompanyRoleDto) => {
    if (!window.confirm(t.settings.deleteUserType)) return;
    const parsed = await fetchApiResult(`/api/teams/${teamId}/company-roles/${role.id}`, {
      method: "DELETE",
      fallbackError: t.common.somethingWentWrong,
    });
    if (!parsed.ok) {
      toast({
        title: t.common.error,
        description:
          parsed.error.errorCode === ERROR_CODES.COMPANY_ROLE_IN_USE
            ? t.settings.userTypeInUse
            : parsed.error.error,
        variant: "destructive",
      });
      return;
    }
    const nextRoles = roles.filter((entry) => entry.id !== role.id);
    applyRoles(nextRoles, setRoles, onRolesChangeRef.current);
    if (editor?.roleId === role.id) setEditor(null);
  };

  return (
    <section className="mb-6 space-y-4">
      <div>
        <h3 className="text-base font-medium text-ink">{t.settings.userTypesTitle}</h3>
        <p className="text-sm text-ink-2">{t.settings.userTypesHint}</p>
      </div>

      <div className="divide-y divide-hairline rounded-lg border border-hairline">
        {FACTORY_ROLES.map((key) => (
          <div
            key={key}
            className="flex items-center justify-between gap-2 px-3 py-2"
          >
            <span className="text-sm text-ink">{factoryRoleLabel(t, key)}</span>
            <span className="text-xs text-ink-3">{t.settings.factoryRoleCannotEdit}</span>
          </div>
        ))}
        {roles.map((role) => (
          <div
            key={role.id}
            className="flex items-center justify-between gap-2 px-3 py-2"
          >
            <span className="text-sm text-ink">{role.name}</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditor(editorFromRole(role))}
              >
                {t.common.edit}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleDelete(role)}
              >
                {t.common.delete}
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Button type="button" variant="outline" onClick={() => setEditor(EMPTY_EDITOR)}>
        {t.settings.newUserType}
      </Button>

      {editor ? (
        <div className="space-y-4 rounded-lg border border-hairline p-3">
          <div>
            <Label htmlFor="user-type-name" className="text-sm font-medium text-ink-2 mb-2 block">
              {t.settings.userTypeName}
            </Label>
            <Input
              id="user-type-name"
              value={editor.name}
              onChange={(event) =>
                setEditor({ ...editor, name: event.target.value })
              }
              placeholder={t.settings.userTypeNamePlaceholder}
              maxLength={40}
              disabled={isSaving}
            />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={applyQrPreset}>
            {t.settings.presetQrStockOut}
          </Button>
          <PermissionBoxes
            selectedPermissions={editor.permissions}
            qrOnly={editor.qrOnly}
            disabled={isSaving}
            onTogglePermission={handleTogglePermission}
            onToggleQrOnly={handleToggleQrOnly}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditor(null)}
              disabled={isSaving}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving || savePayload(editor) == null}
            >
              {t.common.save}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function factoryRoleLabel(
  t: {
    settings: { roleAdmin: string; roleOperator: string; roleViewer: string };
  },
  key: (typeof FACTORY_ROLES)[number]
) {
  if (key === "admin") return t.settings.roleAdmin;
  if (key === "operator") return t.settings.roleOperator;
  return t.settings.roleViewer;
}

function editorFromRole(role: CompanyRoleDto): RoleEditor {
  return {
    roleId: role.id,
    name: role.name,
    permissions: role.permissions,
    qrOnly: role.qrOnly,
  };
}

function withToggledPermission(
  editor: RoleEditor,
  permission: TeamWritePermission,
  next: boolean
): RoleEditor {
  const permissions = next
    ? editor.permissions.includes(permission)
      ? editor.permissions
      : [...editor.permissions, permission]
    : editor.permissions.filter((entry) => entry !== permission);
  const qrOnly =
    permission === "stock:out" && !permissions.includes("stock:out")
      ? false
      : editor.qrOnly;
  return { ...editor, permissions, qrOnly };
}

function withToggledQrOnly(editor: RoleEditor, next: boolean): RoleEditor {
  if (!next) return { ...editor, qrOnly: false };
  const permissions: TeamWritePermission[] = editor.permissions.includes("stock:out")
    ? editor.permissions
    : [...editor.permissions, "stock:out"];
  return { ...editor, qrOnly: true, permissions };
}

function savePayload(editor: RoleEditor): {
  name: string;
  permissions: TeamWritePermission[];
  qrOnly: boolean;
} | null {
  const name = editor.name.trim();
  if (name.length < 2 || name.length > 40) return null;
  const permissions: TeamWritePermission[] =
    editor.qrOnly && !editor.permissions.includes("stock:out")
      ? [...editor.permissions, "stock:out"]
      : editor.permissions;
  return { name, permissions, qrOnly: editor.qrOnly };
}

function upsertRole(roles: CompanyRoleDto[], role: CompanyRoleDto) {
  const index = roles.findIndex((entry) => entry.id === role.id);
  if (index === -1) return [...roles, role];
  return roles.map((entry, entryIndex) => (entryIndex === index ? role : entry));
}

function applyRoles(
  roles: CompanyRoleDto[],
  setRoles: (roles: CompanyRoleDto[]) => void,
  onRolesChange?: (roles: CompanyRoleOption[]) => void
) {
  setRoles(roles);
  onRolesChange?.(roles.map((role) => ({ id: role.id, name: role.name })));
}
