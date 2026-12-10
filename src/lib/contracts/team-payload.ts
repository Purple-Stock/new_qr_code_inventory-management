import type { TeamItemCustomFieldSchemaEntry } from "@/db/schema";
import {
  applyOptionalImageUrl,
  isRecord,
  parseRequiredTrimmedString,
  skipUndefinedOptionalString,
  type ValidationResult,
} from "@/lib/contracts/parse-helpers";

export type TeamUpdatePayload = {
  name?: string;
  notes?: string | null;
  companyName?: string;
  labelCompanyInfo?: string | null;
  labelLogoUrl?: string | null;
  itemCustomFieldSchema?: TeamItemCustomFieldSchemaEntry[] | null;
};

type TeamUpdateReader = (
  body: Record<string, unknown>,
  payload: TeamUpdatePayload
) => ValidationResult<TeamUpdatePayload>;

function readRequiredTeamString(
  key: "name" | "companyName",
  fieldLabel: string,
  requiredError: string
): TeamUpdateReader {
  return (body, payload) => {
    if (body[key] === undefined) {
      return { ok: true, data: payload };
    }
    const parsed = parseRequiredTrimmedString(body[key], fieldLabel);
    if (!parsed.ok) {
      return { ok: false, error: requiredError };
    }
    return { ok: true, data: { ...payload, [key]: parsed.data } };
  };
}

function readOptionalTeamString(
  key: "notes" | "labelCompanyInfo",
  error: string
): TeamUpdateReader {
  return (body, payload) =>
    skipUndefinedOptionalString(body, payload, key, error, (value) => ({
      ...payload,
      [key]: value,
    }));
}

function readLabelLogoUrl(body: Record<string, unknown>, payload: TeamUpdatePayload) {
  return applyOptionalImageUrl(body.labelLogoUrl, payload, "Label logo must be a string", "Label logo must be an image data URL or HTTP URL", (labelLogoUrl) => ({ ...payload, labelLogoUrl }));
}

function readCustomFieldSchemaEntry(
  entry: unknown,
  seenKeys: Set<string>
): ValidationResult<TeamItemCustomFieldSchemaEntry> {
  if (!isRecord(entry)) {
    return { ok: false, error: "Invalid custom field schema format" };
  }

  const keyParsed = parseRequiredTrimmedString(entry.key, "Custom field key");
  const labelParsed = parseRequiredTrimmedString(
    entry.label,
    "Custom field label"
  );
  if (!keyParsed.ok || !labelParsed.ok || typeof entry.active !== "boolean") {
    return { ok: false, error: "Invalid custom field schema entry" };
  }
  if (seenKeys.has(keyParsed.data)) {
    return {
      ok: false,
      error: "Custom field schema contains duplicate keys",
    };
  }
  seenKeys.add(keyParsed.data);
  return {
    ok: true,
    data: {
      key: keyParsed.data,
      label: labelParsed.data,
      active: entry.active,
    },
  };
}

function readItemCustomFieldSchema(
  body: Record<string, unknown>,
  payload: TeamUpdatePayload
): ValidationResult<TeamUpdatePayload> {
  if (body.itemCustomFieldSchema === undefined) {
    return { ok: true, data: payload };
  }
  if (body.itemCustomFieldSchema === null) {
    return { ok: true, data: { ...payload, itemCustomFieldSchema: null } };
  }
  if (!Array.isArray(body.itemCustomFieldSchema)) {
    return { ok: false, error: "Invalid custom field schema format" };
  }

  const parsedSchema: TeamItemCustomFieldSchemaEntry[] = [];
  const seenKeys = new Set<string>();
  for (const entry of body.itemCustomFieldSchema) {
    const parsed = readCustomFieldSchemaEntry(entry, seenKeys);
    if (!parsed.ok) {
      return parsed;
    }
    parsedSchema.push(parsed.data);
  }
  return {
    ok: true,
    data: { ...payload, itemCustomFieldSchema: parsedSchema },
  };
}

const TEAM_UPDATE_READERS: TeamUpdateReader[] = [
  readRequiredTeamString("name", "Team name", "Team name is required"),
  readOptionalTeamString("notes", "Notes must be a string"),
  readRequiredTeamString(
    "companyName",
    "Company name",
    "Company name is required"
  ),
  readOptionalTeamString(
    "labelCompanyInfo",
    "Label company info must be a string"
  ),
  readLabelLogoUrl,
  readItemCustomFieldSchema,
];

export function parseTeamUpdatePayload(
  body: unknown
): ValidationResult<TeamUpdatePayload> {
  if (!isRecord(body)) {
    return { ok: false, error: "Invalid request payload" };
  }

  let payload: TeamUpdatePayload = {};
  for (const read of TEAM_UPDATE_READERS) {
    const next = read(body, payload);
    if (!next.ok) {
      return next;
    }
    payload = next.data;
  }
  return { ok: true, data: payload };
}
