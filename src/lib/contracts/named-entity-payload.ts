import {
  failIfInvalid,
  isRecord,
  parseOptionalTrimmedString,
  parseRequiredTrimmedString,
  type ValidationResult,
} from "@/lib/contracts/parse-helpers";

export function parseNameAndOptionalText<ExtraKey extends string>(
  body: unknown,
  options: {
    nameField: string;
    nameRequiredError: string;
    extraKey: ExtraKey;
    extraTypeError: string;
  }
): ValidationResult<{ name: string } & Record<ExtraKey, string | null>> {
  if (!isRecord(body)) {
    return { ok: false, error: "Invalid request payload" };
  }

  const nameParsed = parseRequiredTrimmedString(body.name, options.nameField);
  if (!nameParsed.ok) {
    return { ok: false, error: options.nameRequiredError };
  }

  const extraParsed = failIfInvalid(
    parseOptionalTrimmedString(body[options.extraKey]),
    options.extraTypeError
  );
  if (!extraParsed.ok) {
    return extraParsed;
  }

  return {
    ok: true,
    data: {
      name: nameParsed.data,
      [options.extraKey]: extraParsed.data ?? null,
    } as { name: string } & Record<ExtraKey, string | null>,
  };
}

const TEAM_CREATE = {
  nameField: "Team name",
  nameRequiredError: "Team name is required",
  extraKey: "notes" as const,
  extraTypeError: "Notes must be a string",
};

const LOCATION_CREATE = {
  nameField: "Location name",
  nameRequiredError: "Location name is required",
  extraKey: "description" as const,
  extraTypeError: "Description must be a string",
};

export function parseTeamCreatePayload(body: unknown) {
  return parseNameAndOptionalText(body, TEAM_CREATE);
}

export function parseLocationPayload(body: unknown) {
  return parseNameAndOptionalText(body, LOCATION_CREATE);
}
