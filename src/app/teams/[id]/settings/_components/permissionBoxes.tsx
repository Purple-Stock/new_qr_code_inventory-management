"use client";

import { useTranslation } from "@/lib/i18n";
import {
  TEAM_WRITE_PERMISSIONS,
  type TeamWritePermission,
} from "@/lib/team-permissions";

const PERMISSION_COPY_KEYS = {
  "item:write": "permissionItemWrite",
  "item:delete": "permissionItemDelete",
  "location:write": "permissionLocationWrite",
  "location:delete": "permissionLocationDelete",
  "stock:in": "permissionStockIn",
  "stock:out": "permissionStockOut",
  "stock:move": "permissionStockMove",
  "stock:adjust": "permissionStockAdjust",
  "transaction:delete": "permissionTransactionDelete",
} as const;

type PermissionBoxesProps = {
  selectedPermissions: readonly string[];
  qrOnly: boolean;
  disabled?: boolean;
  onTogglePermission?: (permission: TeamWritePermission, next: boolean) => void;
  onToggleQrOnly?: (next: boolean) => void;
};

export function PermissionBoxes({
  selectedPermissions,
  qrOnly,
  disabled = false,
  onTogglePermission,
  onToggleQrOnly,
}: PermissionBoxesProps) {
  const { t } = useTranslation();
  const selected = new Set(selectedPermissions);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {TEAM_WRITE_PERMISSIONS.map((permission) => (
        <label key={permission} className="flex items-center gap-2 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={selected.has(permission)}
            disabled={disabled}
            onChange={() => {
              if (disabled) return;
              onTogglePermission?.(permission, !selected.has(permission));
            }}
          />
          <span>{t.settings[PERMISSION_COPY_KEYS[permission]]}</span>
        </label>
      ))}
      <label className="flex items-center gap-2 text-sm text-ink-2">
        <input
          type="checkbox"
          checked={qrOnly}
          disabled={disabled}
          onChange={() => {
            if (disabled) return;
            onToggleQrOnly?.(!qrOnly);
          }}
        />
        <span>{t.settings.permissionQrOnly}</span>
      </label>
      <p className="text-xs text-ink-3 sm:col-span-2">
        {t.settings.permissionQrOnlyHint}
      </p>
    </div>
  );
}
