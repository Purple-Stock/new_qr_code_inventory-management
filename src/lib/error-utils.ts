function getErrorText(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }

  const maybeMessage = (error as { message?: unknown }).message;
  return typeof maybeMessage === "string" ? maybeMessage : null;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return getErrorText(error) ?? fallback;
}

function constraintErrorMatches(
  error: unknown,
  isMatch: (value: string) => boolean
): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const message = getErrorText(error);
  if (message && isMatch(message)) {
    return true;
  }

  const record = error as {
    code?: unknown;
    extendedCode?: unknown;
    cause?: unknown;
  };
  if (typeof record.code === "string" && isMatch(record.code)) {
    return true;
  }
  if (typeof record.extendedCode === "string" && isMatch(record.extendedCode)) {
    return true;
  }

  return constraintErrorMatches(record.cause, isMatch);
}

function isUniqueConstraintText(value: string): boolean {
  return (
    value.includes("UNIQUE constraint") ||
    value.includes("SQLITE_CONSTRAINT_UNIQUE")
  );
}

export function isUniqueConstraintError(error: unknown): boolean {
  return constraintErrorMatches(error, isUniqueConstraintText);
}

function isForeignKeyConstraintText(value: string): boolean {
  return (
    value.includes("FOREIGN KEY constraint") ||
    value.includes("SQLITE_CONSTRAINT_FOREIGNKEY")
  );
}

export function isForeignKeyConstraintError(error: unknown): boolean {
  return constraintErrorMatches(error, isForeignKeyConstraintText);
}
