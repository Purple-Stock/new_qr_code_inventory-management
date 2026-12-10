import {
  failIfInvalid,
  isRecord,
  parseOptionalInteger,
  parseOptionalTrimmedString,
  type ValidationResult,
} from "@/lib/contracts/parse-helpers";

type DurationOptions = {
  defaultDays: number;
  maxDays: number;
  rangeError: string;
  rejectNullDuration: boolean;
};

const TRIAL_DURATION: DurationOptions = {
  defaultDays: 14,
  maxDays: 30,
  rangeError: "Duration must be an integer between 1 and 30 days",
  rejectNullDuration: true,
};

const ACTIVATION_DURATION: DurationOptions = {
  defaultDays: 30,
  maxDays: 365,
  rangeError: "Duration must be an integer between 1 and 365 days",
  rejectNullDuration: false,
};

function resolveDurationDays(
  raw: unknown,
  options: DurationOptions
): ValidationResult<number> {
  const durationParsed = parseOptionalInteger(raw);
  if (!durationParsed.ok) {
    return { ok: false, error: options.rangeError };
  }
  if (options.rejectNullDuration && durationParsed.data === null) {
    return { ok: false, error: options.rangeError };
  }

  const durationDays = durationParsed.data ?? options.defaultDays;
  if (durationDays < 1 || durationDays > options.maxDays) {
    return { ok: false, error: options.rangeError };
  }
  if (!Number.isInteger(durationDays)) {
    return { ok: false, error: options.rangeError };
  }
  return { ok: true, data: durationDays };
}

function parseReasonField(raw: unknown): ValidationResult<string | null> {
  const reasonParsed = failIfInvalid(
    parseOptionalTrimmedString(raw),
    "Reason must be a string"
  );
  if (!reasonParsed.ok) {
    return reasonParsed;
  }
  if (reasonParsed.data && reasonParsed.data.length > 200) {
    return { ok: false, error: "Reason must have at most 200 characters" };
  }
  return { ok: true, data: reasonParsed.data ?? null };
}

export function parseDurationDaysPayload(
  body: unknown,
  options: DurationOptions
): ValidationResult<{ durationDays: number; reason: string | null }> {
  if (!isRecord(body)) {
    return { ok: false, error: "Invalid request payload" };
  }

  const durationDays = resolveDurationDays(body.durationDays, options);
  if (!durationDays.ok) {
    return durationDays;
  }

  const reason = parseReasonField(body.reason);
  if (!reason.ok) {
    return reason;
  }

  return {
    ok: true,
    data: { durationDays: durationDays.data, reason: reason.data },
  };
}

export function parseTeamManualTrialPayload(body: unknown) {
  return parseDurationDaysPayload(body, TRIAL_DURATION);
}

export function parseTeamManualActivationPayload(body: unknown) {
  return parseDurationDaysPayload(body, ACTIVATION_DURATION);
}
