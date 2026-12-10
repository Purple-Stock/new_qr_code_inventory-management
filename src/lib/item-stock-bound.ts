export type ParsedStockBound =
  | { ok: true; value: number | null }
  | { ok: false };

export function parseNonNegativeStockBound(raw: string): ParsedStockBound {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false };
  }

  return { ok: true, value: parsed };
}

export function formatStockBoundInput(
  value: number | null | undefined,
  emptyWhenZero: boolean
): string {
  if (value == null) {
    return "";
  }
  if (emptyWhenZero && value === 0) {
    return "";
  }
  return String(value);
}
