"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QRCodeDisplay } from "@/components/QRCodeDisplay";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type LabelPreviewItem = {
  name: string | null;
  sku: string | null;
  barcode: string | null;
  currentStock: number | null;
};

export type LabelPreviewTeam = {
  name: string;
  companyName?: string | null;
  labelCompanyInfo?: string | null;
  labelLogoUrl?: string | null;
};

export type LabelPreviewCustomField = {
  key: string;
  label: string;
  value: string;
};

type PreviewScale = "real" | "fit";

export function getLabelPreviewSheetStyle(
  previewScale: PreviewScale,
  widthCm: number,
  heightCm: number
): CSSProperties {
  if (previewScale === "fit") {
    return {
      width: `min(100%, calc(100cqh * ${widthCm} / ${heightCm}))`,
      height: "auto",
      maxWidth: "100%",
      maxHeight: "100%",
      aspectRatio: `${widthCm} / ${heightCm}`,
    };
  }

  return {
    width: `${widthCm}cm`,
    height: `${heightCm}cm`,
    maxWidth: "none",
  };
}

type LabelPreviewModalProps = {
  isOpen: boolean;
  onClose: () => void;
  widthCm: number;
  heightCm: number;
  qrSizeLabel: string;
  includeQRCode: boolean;
  includeBarcode: boolean;
  includeItemName: boolean;
  includeSKU: boolean;
  includeStock: boolean;
  includeCompanyInfo: boolean;
  previewItem: LabelPreviewItem | null;
  previewCustomFields: LabelPreviewCustomField[];
  team: LabelPreviewTeam;
  qrScaleStyle: CSSProperties;
  unnamedItemLabel: string;
};

function collectContentChips(options: {
  includeQRCode: boolean;
  includeBarcode: boolean;
  includeItemName: boolean;
  includeSKU: boolean;
  includeStock: boolean;
  labels: {
    includeQRCode: string;
    includeBarcode: string;
    includeItemName: string;
    includeSKU: string;
    includeStock: string;
  };
}): string[] {
  return [
    options.includeQRCode ? options.labels.includeQRCode : null,
    options.includeBarcode ? options.labels.includeBarcode : null,
    options.includeItemName ? options.labels.includeItemName : null,
    options.includeSKU ? options.labels.includeSKU : null,
    options.includeStock ? options.labels.includeStock : null,
  ].filter((label): label is string => Boolean(label));
}

export function LabelPreviewModal({
  isOpen,
  onClose,
  widthCm,
  heightCm,
  qrSizeLabel,
  includeQRCode,
  includeBarcode,
  includeItemName,
  includeSKU,
  includeStock,
  includeCompanyInfo,
  previewItem,
  previewCustomFields,
  team,
  qrScaleStyle,
  unnamedItemLabel,
}: LabelPreviewModalProps) {
  const { t } = useTranslation();
  const [previewScale, setPreviewScale] = useState<PreviewScale>("real");

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    if (typeof window.matchMedia === "function") {
      setPreviewScale(window.matchMedia("(max-width: 639px)").matches ? "fit" : "real");
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const contentChips = collectContentChips({
    includeQRCode,
    includeBarcode,
    includeItemName,
    includeSKU,
    includeStock,
    labels: t.labels,
  });
  const sheetStyle = getLabelPreviewSheetStyle(previewScale, widthCm, heightCm);

  return (
    <div
      data-testid="label-preview-overlay"
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-ink/50 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="label-preview-title"
        className="flex h-dvh w-full max-w-4xl flex-col overflow-hidden bg-white pb-[env(safe-area-inset-bottom)] shadow-float sm:h-auto sm:max-h-[92vh] sm:rounded-xl sm:pb-0"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 id="label-preview-title" className="text-lg font-medium text-ink sm:text-xl">
              {t.labels.previewModalTitle}
            </h2>
            <p className="mt-1 hidden text-sm text-ink-2 sm:block">
              {t.labels.previewModalDescription}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            aria-label={t.common.close}
            onClick={onClose}
            className="h-10 w-10 shrink-0 p-0 text-ink-3 hover:bg-raised"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 sm:grid sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:gap-6 sm:p-6">
          <aside className="order-2 shrink-0 space-y-2 border-t border-hairline pt-3 sm:order-none sm:col-start-1 sm:row-start-1 sm:space-y-4 sm:border-t-0 sm:pt-0">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-ink-3">{t.labels.previewLabel}</p>
                <p className="mt-1 text-base font-medium tabular-nums text-ink sm:text-lg">
                  {`${widthCm} x ${heightCm} cm`}
                </p>
              </div>
              <p className="text-sm text-ink-2">
                <span className="font-medium text-ink">{t.labels.qrSizeLabel}</span>
                {` ${qrSizeLabel}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-hairline bg-white p-0.5">
                <button
                  type="button"
                  aria-pressed={previewScale === "fit"}
                  onClick={() => setPreviewScale("fit")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    previewScale === "fit"
                      ? "bg-brand text-white"
                      : "text-ink-2 hover:bg-raised hover:text-ink"
                  )}
                >
                  {t.labels.previewScaleFit}
                </button>
                <button
                  type="button"
                  aria-pressed={previewScale === "real"}
                  onClick={() => setPreviewScale("real")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    previewScale === "real"
                      ? "bg-brand text-white"
                      : "text-ink-2 hover:bg-raised hover:text-ink"
                  )}
                >
                  {t.labels.previewScaleReal}
                </button>
              </div>
              <div className="inline-flex items-center gap-2 rounded-lg border border-hairline bg-white px-3 py-2">
                <span className="block h-1 w-[1cm] rounded-full bg-brand" />
                <span className="text-xs font-medium text-ink-2">1 cm</span>
              </div>
            </div>

            <div>
              <p className="hidden text-sm font-medium text-ink sm:block">
                {t.labels.settingsContentTitle}
              </p>
              <div className="flex flex-wrap gap-1.5 sm:mt-2">
                {contentChips.map((chip) => (
                  <span
                    key={chip}
                    data-testid="label-preview-content-chip"
                    className="rounded-md border border-hairline bg-raised px-2 py-1 text-xs text-ink-2"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>
            <p className="hidden text-xs text-ink-3 sm:block">{t.labels.previewScaleDisclaimer}</p>
          </aside>

          <div
            data-testid="label-preview-viewport"
            data-preview-scale={previewScale}
            className={cn(
              "[container-type:size] order-1 flex min-h-0 flex-1 justify-center overflow-auto rounded-xl border border-dashed border-hairline bg-raised p-3 sm:order-none sm:col-start-2 sm:row-start-1 sm:p-6",
              previewScale === "fit" ? "items-center" : "items-start"
            )}
          >
            {previewItem ? (
              <div
                data-testid="label-preview-sheet"
                className="flex shrink-0 flex-col rounded-xl border border-hairline bg-white p-4 shadow-rest"
                style={sheetStyle}
              >
                <div className="flex min-h-0 flex-1 flex-col">
                  {includeQRCode && previewItem.barcode ? (
                    <div className="flex items-start justify-center pt-2">
                      <div className="transition-transform" style={qrScaleStyle}>
                        <QRCodeDisplay value={previewItem.barcode} size={170} />
                      </div>
                    </div>
                  ) : (
                    <div className="flex min-h-[140px] items-center justify-center rounded-xl border border-dashed border-hairline bg-white px-6 py-8 text-center text-sm text-ink-3">
                      {t.labels.previewNoQr}
                    </div>
                  )}
                  {includeItemName && (previewItem.name || unnamedItemLabel) ? (
                    <div className="pt-4 text-center">
                      <h3 className="text-[20px] font-medium leading-tight text-ink">
                        {previewItem.name || unnamedItemLabel}
                      </h3>
                    </div>
                  ) : null}
                  {includeSKU && previewItem.sku ? (
                    <p className="pt-1 text-center text-[15px] text-ink-2">{`SKU: ${previewItem.sku}`}</p>
                  ) : null}
                  {includeBarcode && previewItem.barcode ? (
                    <p className="pt-1 text-center text-[14px] text-ink-2">{previewItem.barcode}</p>
                  ) : null}
                  {includeStock && previewItem.currentStock !== null ? (
                    <p className="pt-1 text-center text-[14px] text-ink-2">{`Stock: ${previewItem.currentStock}`}</p>
                  ) : null}
                  {previewCustomFields.length > 0 ? (
                    <div className="pt-4 text-[14px] text-ink-2">
                      {previewCustomFields.map((field) => (
                        <p key={field.key} className="leading-snug">{`${field.label}: ${field.value}`}</p>
                      ))}
                    </div>
                  ) : null}
                  <div className="mt-auto pt-5">
                    {includeCompanyInfo &&
                    (team.labelLogoUrl || team.companyName || team.labelCompanyInfo) ? (
                      <div className="flex items-center gap-3 text-ink-2">
                        {team.labelLogoUrl ? (
                          <img
                            src={team.labelLogoUrl}
                            alt={team.companyName || team.name}
                            className="h-16 w-16 rounded-xl border border-hairline bg-white object-contain"
                          />
                        ) : (
                          <div className="h-16 w-16 rounded-xl border border-hairline bg-raised" />
                        )}
                        <div className="min-w-0">
                          {team.companyName ? (
                            <p className="text-[14px] font-medium leading-snug text-ink">
                              {team.companyName}
                            </p>
                          ) : null}
                          {team.labelCompanyInfo ? (
                            <p className="text-[13px] leading-snug text-ink-3">
                              {team.labelCompanyInfo}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex min-h-[200px] w-full items-center justify-center px-6 text-center text-sm text-ink-3 sm:min-h-[360px]">
                {t.labels.previewEmpty}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
