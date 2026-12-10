export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseString(
  value: unknown,
  field: string
): ValidationResult<string> {
  if (typeof value !== "string") {
    return { ok: false, error: `${field} must be a string` };
  }

  return { ok: true, data: value };
}

export function parseRequiredTrimmedString(
  value: unknown,
  field: string
): ValidationResult<string> {
  const parsed = parseString(value, field);
  if (!parsed.ok) {
    return parsed;
  }

  const trimmed = parsed.data.trim();
  if (!trimmed) {
    return { ok: false, error: `${field} is required` };
  }

  return { ok: true, data: trimmed };
}

export function parseOptionalTrimmedString(
  value: unknown
): ValidationResult<string | null | undefined> {
  if (value === undefined) {
    return { ok: true, data: undefined };
  }
  if (value === null) {
    return { ok: true, data: null };
  }
  if (typeof value !== "string") {
    return { ok: false, error: "Field must be a string" };
  }
  return { ok: true, data: value.trim() || null };
}

export function parseNumber(
  value: unknown,
  field: string
): ValidationResult<number> {
  if (typeof value === "number" && Number.isFinite(value)) {
    return { ok: true, data: value };
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return { ok: true, data: parsed };
    }
  }
  return { ok: false, error: `${field} must be a valid number` };
}

function parseOptionalNumeric<B extends null | undefined>(
  value: unknown,
  blank: B
): ValidationResult<number | B | undefined> {
  if (value === undefined) {
    return { ok: true, data: undefined };
  }
  if (value === null || value === "") {
    return { ok: true, data: blank };
  }
  const parsed = parseNumber(value, "Field");
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, data: parsed.data };
}

export function parseOptionalNumber(
  value: unknown
): ValidationResult<number | undefined> {
  return parseOptionalNumeric(value, undefined);
}

export function parseNullableNumber(
  value: unknown
): ValidationResult<number | null | undefined> {
  return parseOptionalNumeric(value, null);
}

export function parseOptionalInteger(
  value: unknown
): ValidationResult<number | null | undefined> {
  const parsed = parseOptionalNumeric(value, null);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.data != null && !Number.isInteger(parsed.data)) {
    return { ok: false, error: "Field must be an integer" };
  }
  return parsed;
}

export function isImageDataOrHttpUrl(value: string): boolean {
  return value.startsWith("data:image/") || /^https?:\/\//i.test(value);
}

export function failIfInvalid<T>(
  parsed: ValidationResult<T>,
  error: string
): ValidationResult<T> {
  if (!parsed.ok) {
    return { ok: false, error };
  }
  return parsed;
}

export function parseOptionalImageUrl(
  value: unknown,
  typeError: string,
  formatError: string
): ValidationResult<string | null | undefined> {
  if (value === undefined) {
    return { ok: true, data: undefined };
  }
  const parsed = failIfInvalid(parseOptionalTrimmedString(value), typeError);
  if (!parsed.ok) {
    return parsed;
  }
  const url = parsed.data == null ? null : parsed.data;
  if (url && !isImageDataOrHttpUrl(url)) {
    return { ok: false, error: formatError };
  }
  return { ok: true, data: url };
}

export function skipUndefinedOptionalString<T>(
  body: Record<string, unknown>,
  payload: T,
  key: string,
  error: string,
  assign: (value: string | null) => T
): ValidationResult<T> {
  if (body[key] === undefined) {
    return { ok: true, data: payload };
  }
  const parsed = failIfInvalid(parseOptionalTrimmedString(body[key]), error);
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, data: assign(parsed.data == null ? null : parsed.data) };
}

export function applyOptionalImageUrl<T>(
  value: unknown,
  payload: T,
  typeError: string,
  formatError: string,
  assign: (url: string | null) => T
): ValidationResult<T> {
  if (value === undefined) {
    return { ok: true, data: payload };
  }
  const parsed = parseOptionalImageUrl(value, typeError, formatError);
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, data: assign(parsed.data == null ? null : parsed.data) };
}
