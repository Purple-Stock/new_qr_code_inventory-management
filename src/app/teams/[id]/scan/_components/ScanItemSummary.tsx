"use client";

import { useEffect, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { createStockOutAction } from "@/app/teams/[id]/stock-out/_actions/createStockTransaction";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast-simple";
import { useTranslation } from "@/lib/i18n";
import type { TeamDto } from "@/lib/services/types";

export type ScanLookupItem = {
  id: number;
  name: string | null;
  sku: string | null;
  barcode: string | null;
  currentStock: number | null;
  locationId?: number | null;
  locationName: string | null;
  photoData: string | null;
  customFields: Record<string, string> | null;
};

type ScanItemSummaryProps = {
  item: ScanLookupItem;
  qrOnly: boolean;
  teamId: number;
  customFieldSchema: TeamDto["itemCustomFieldSchema"];
  onClose: () => void;
};

type ToastFn = (opts: {
  variant?: "destructive" | "success" | "default";
  title?: string;
  description: string;
}) => void;

export function clampScanQuantity(value: number, stock: number): number {
  const max = Math.max(1, Math.floor(stock));
  if (!Number.isFinite(value)) return 1;
  return Math.min(max, Math.max(1, Math.trunc(value)));
}

function stockOutPayload(item: ScanLookupItem, quantity: number) {
  return {
    itemId: item.id,
    quantity,
    locationId: item.locationId ?? null,
    notes: null,
  };
}

function customFieldLabels(schema: TeamDto["itemCustomFieldSchema"]) {
  return new Map(
    (schema ?? [])
      .filter((field) => field.active)
      .map((field) => [field.key, field.label])
  );
}

function filledCustomFields(item: ScanLookupItem) {
  return Object.entries(item.customFields ?? {}).filter(([, value]) => Boolean(value));
}

async function confirmScanStockOut(args: {
  teamId: number;
  item: ScanLookupItem;
  quantity: number;
  toast: ToastFn;
  errorTitle: string;
  successDescription: string;
  onClose: () => void;
}) {
  const result = await createStockOutAction(
    args.teamId,
    stockOutPayload(args.item, args.quantity)
  );
  if (!result.success) {
    args.toast({
      variant: "destructive",
      title: args.errorTitle,
      description: result.error || args.errorTitle,
    });
    return;
  }
  args.toast({
    variant: "success",
    description: args.successDescription,
  });
  args.onClose();
}

function ScanSummaryPhoto({ item, unnamed, noPhoto }: {
  item: ScanLookupItem;
  unnamed: string;
  noPhoto: string;
}) {
  if (item.photoData) {
    return (
      <img
        src={item.photoData}
        alt={item.name || unnamed}
        className="w-full h-40 object-cover rounded-lg border border-hairline"
      />
    );
  }
  return (
    <div className="w-full h-40 rounded-lg border border-dashed border-hairline bg-raised flex items-center justify-center text-xs text-ink-3 text-center px-2">
      {noPhoto}
    </div>
  );
}

function ScanSummaryField({ label, value, mono }: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div>
      <p className="text-xs text-ink-3">{label}</p>
      <p className={mono ? "font-mono text-sm text-ink" : "font-medium text-ink"}>{value}</p>
    </div>
  );
}

function ScanCustomFields({
  item,
  schema,
  title,
}: {
  item: ScanLookupItem;
  schema: TeamDto["itemCustomFieldSchema"];
  title: string;
}) {
  const fields = filledCustomFields(item);
  if (fields.length === 0) return null;
  const labels = customFieldLabels(schema);
  return (
    <div>
      <p className="text-xs text-ink-3">{title}</p>
      <div className="mt-2 space-y-2">
        {fields.map(([key, value]) => (
          <div key={key} className="rounded-md border border-hairline px-3 py-2">
            <p className="text-[11px] text-ink-3">{labels.get(key) ?? key}</p>
            <p className="text-sm font-medium text-ink break-words">{value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScanStockOutStepper({
  quantity,
  stock,
  quantityLabel,
  onChange,
}: {
  quantity: number;
  stock: number;
  quantityLabel: string;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor="scan-stock-out-quantity" className="text-xs text-ink-3">
        {quantityLabel}
      </Label>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-10 w-10 p-0"
          aria-label="Decrement"
          disabled={quantity <= 1}
          onClick={() => onChange(clampScanQuantity(quantity - 1, stock))}
        >
          <Minus className="h-4 w-4" />
        </Button>
        <Input
          id="scan-stock-out-quantity"
          type="number"
          min={1}
          step={1}
          max={Math.max(1, stock)}
          value={quantity}
          onChange={(event) => onChange(clampScanQuantity(Number(event.target.value), stock))}
          className="w-20 sm:w-24 h-10 text-center text-sm font-semibold border-hairline"
        />
        <Button
          type="button"
          variant="outline"
          className="h-10 w-10 p-0"
          aria-label="Increment"
          disabled={quantity >= stock}
          onClick={() => onChange(clampScanQuantity(quantity + 1, stock))}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export function ScanItemSummary({
  item,
  qrOnly,
  teamId,
  customFieldSchema,
  onClose,
}: ScanItemSummaryProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [quantity, setQuantity] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const stock = item.currentStock ?? 0;
  const confirmDisabled = isSubmitting || stock <= 0 || quantity > stock;

  useEffect(() => {
    setQuantity(1);
    setIsSubmitting(false);
  }, [item.id, item.locationId]);

  const handleConfirm = async () => {
    if (confirmDisabled) return;
    setIsSubmitting(true);
    try {
      await confirmScanStockOut({
        teamId,
        item,
        quantity,
        toast,
        errorTitle: t.common.error,
        successDescription: t.scan.stockOutSuccess,
        onClose,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center">
      <div className="w-full max-w-xl max-h-[85vh] bg-white rounded-xl shadow-float overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
          <h3 className="text-lg font-medium text-ink">{t.scan.summaryTitle}</h3>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={onClose}
            aria-label={t.common.close}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-[160px,1fr] gap-4 overflow-y-auto">
          <ScanSummaryPhoto
            item={item}
            unnamed={t.items.unnamedItem}
            noPhoto={t.scan.noPhoto}
          />
          <div className="space-y-3">
            <ScanSummaryField label={t.items.item} value={item.name || t.items.unnamedItem} />
            <ScanSummaryField label={t.items.sku} value={item.sku || "-"} />
            <ScanSummaryField label={t.labels.barcode} value={item.barcode || "-"} mono />
            <ScanSummaryField label={t.items.stock} value={String(stock)} />
            <ScanSummaryField
              label={t.locations.title}
              value={item.locationName || t.reports.noLocation}
            />
            <ScanCustomFields
              item={item}
              schema={customFieldSchema}
              title={t.itemForm.customFieldsTitle}
            />
          </div>
        </div>
        {qrOnly ? (
          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-hairline space-y-3">
            <ScanStockOutStepper
              quantity={quantity}
              stock={stock}
              quantityLabel={t.scan.quantityToRemove}
              onChange={setQuantity}
            />
            {stock <= 0 ? (
              <p className="text-sm text-negative">{t.scan.stockOutEmpty}</p>
            ) : null}
            <Button
              className="w-full h-11 bg-brand hover:bg-brand-hover"
              disabled={confirmDisabled}
              onClick={() => void handleConfirm()}
            >
              {t.scan.confirmStockOut}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
