import {
  isRecord,
  parseRequiredTrimmedString,
  type ValidationResult,
} from "@/lib/contracts/parse-helpers";

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = normalizeEmail(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function parseLoginPayload(body: unknown): ValidationResult<{
  email: string;
  password: string;
}> {
  if (!isRecord(body)) {
    return { ok: false, error: "Invalid request payload" };
  }

  const emailParsed = parseRequiredTrimmedString(body.email, "Email");
  if (!emailParsed.ok) {
    return { ok: false, error: "Email and password are required" };
  }

  const passwordParsed = parseRequiredTrimmedString(body.password, "Password");
  if (!passwordParsed.ok) {
    return { ok: false, error: "Email and password are required" };
  }

  return {
    ok: true,
    data: {
      email: normalizeEmail(emailParsed.data),
      password: passwordParsed.data,
    },
  };
}

function parseOptionalPhone(value: unknown): ValidationResult<string | null> {
  if (value === undefined || value === null) {
    return { ok: true, data: null };
  }

  if (typeof value !== "string") {
    return { ok: false, error: "Phone must be a string" };
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: true, data: null };
  }

  const digits = trimmed.replace(/\D/g, "");
  const hasValidChars = /^\+?[\d\s().-]+$/.test(trimmed);
  if (!hasValidChars || digits.length < 8 || digits.length > 15) {
    return { ok: false, error: "Invalid phone number" };
  }

  return { ok: true, data: trimmed };
}

export function parseSignupPayload(body: unknown): ValidationResult<{
  email: string;
  password: string;
  companyName: string;
  phone: string | null;
}> {
  if (!isRecord(body)) {
    return { ok: false, error: "Invalid request payload" };
  }

  const emailParsed = parseRequiredTrimmedString(body.email, "Email");
  const passwordParsed = parseRequiredTrimmedString(body.password, "Password");
  const companyNameParsed = parseRequiredTrimmedString(
    body.companyName,
    "Company name"
  );
  const phoneParsed = parseOptionalPhone(body.phone);

  if (!emailParsed.ok || !passwordParsed.ok || !companyNameParsed.ok) {
    return {
      ok: false,
      error: "Email, password and company name are required",
    };
  }

  if (!phoneParsed.ok) {
    return { ok: false, error: phoneParsed.error };
  }

  const normalizedEmail = normalizeEmail(emailParsed.data);
  if (!isValidEmail(normalizedEmail)) {
    return { ok: false, error: "Invalid email format" };
  }

  if (passwordParsed.data.length < 6) {
    return { ok: false, error: "Password must be at least 6 characters" };
  }

  return {
    ok: true,
    data: {
      email: normalizedEmail,
      password: passwordParsed.data,
      companyName: companyNameParsed.data,
      phone: phoneParsed.data,
    },
  };
}

export function parsePasswordChangePayload(body: unknown): ValidationResult<{
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}> {
  if (!isRecord(body)) {
    return { ok: false, error: "PASSWORD_FIELDS_REQUIRED" };
  }

  const currentParsed = parseRequiredTrimmedString(
    body.currentPassword,
    "currentPassword"
  );
  const nextParsed = parseRequiredTrimmedString(
    body.newPassword,
    "newPassword"
  );
  const confirmParsed = parseRequiredTrimmedString(
    body.confirmPassword,
    "confirmPassword"
  );
  if (!currentParsed.ok || !nextParsed.ok || !confirmParsed.ok) {
    return { ok: false, error: "PASSWORD_FIELDS_REQUIRED" };
  }

  if (nextParsed.data.length < 6) {
    return { ok: false, error: "PASSWORD_TOO_SHORT" };
  }

  if (nextParsed.data !== confirmParsed.data) {
    return { ok: false, error: "PASSWORD_CONFIRMATION_MISMATCH" };
  }

  if (currentParsed.data === nextParsed.data) {
    return { ok: false, error: "PASSWORD_MUST_DIFFER" };
  }

  return {
    ok: true,
    data: {
      currentPassword: currentParsed.data,
      newPassword: nextParsed.data,
      confirmPassword: confirmParsed.data,
    },
  };
}
