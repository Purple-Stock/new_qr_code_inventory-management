import { faker } from "@faker-js/faker";
import {
  failIfInvalid,
  isRecord,
  parseNumber,
  parseOptionalInteger,
  parseOptionalNumber,
  parseOptionalImageUrl,
  parseOptionalTrimmedString,
  parseRequiredTrimmedString,
  skipUndefinedOptionalString,
} from "@/lib/contracts/parse-helpers";

describe("isRecord", () => {
  it("accepts a plain object and rejects null or a string", () => {
    expect(isRecord({ sku: faker.string.alphanumeric(4) })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord(faker.lorem.word())).toBe(false);
  });
});

describe("parseRequiredTrimmedString", () => {
  it("requires a non-empty string", () => {
    const name = faker.commerce.productName();
    expect(parseRequiredTrimmedString(` ${name} `, "Item name")).toEqual({
      ok: true,
      data: name,
    });
    expect(parseRequiredTrimmedString("  ", "Item name")).toEqual({
      ok: false,
      error: "Item name is required",
    });
    expect(parseRequiredTrimmedString(1, "Item name")).toEqual({
      ok: false,
      error: "Item name must be a string",
    });
  });
});

describe("parseNumber", () => {
  it("accepts a finite number or numeric string", () => {
    expect(parseNumber(4, "Stock")).toEqual({ ok: true, data: 4 });
    expect(parseNumber(" 8.5 ", "Stock")).toEqual({ ok: true, data: 8.5 });
    expect(parseNumber("nope", "Stock")).toEqual({
      ok: false,
      error: "Stock must be a valid number",
    });
    expect(parseNumber("", "Stock")).toEqual({
      ok: false,
      error: "Stock must be a valid number",
    });
    expect(parseNumber(Number.NaN, "Stock")).toEqual({
      ok: false,
      error: "Stock must be a valid number",
    });
  });
});

describe("parseOptionalNumber", () => {
  it("keeps undefined and rejects garbage", () => {
    expect(parseOptionalNumber(undefined)).toEqual({
      ok: true,
      data: undefined,
    });
    expect(parseOptionalNumber("")).toEqual({ ok: true, data: undefined });
    expect(parseOptionalInteger("3")).toEqual({ ok: true, data: 3 });
    expect(parseOptionalInteger("1.5")).toEqual({
      ok: false,
      error: "Field must be an integer",
    });
    expect(parseOptionalNumber("nope")).toEqual({
      ok: false,
      error: "Field must be a valid number",
    });
  });
});

describe("failIfInvalid", () => {
  it("replaces the parser error message", () => {
    expect(
      failIfInvalid(parseNumber("x", "Stock"), "Stock must be a valid number")
    ).toEqual({ ok: false, error: "Stock must be a valid number" });
    expect(failIfInvalid(parseNumber(2, "Stock"), "unused")).toEqual({
      ok: true,
      data: 2,
    });
  });
});

describe("parseOptionalImageUrl", () => {
  it("keeps undefined so update payloads can omit the field", () => {
    expect(parseOptionalImageUrl(undefined, "type", "format")).toEqual({
      ok: true,
      data: undefined,
    });
  });

  it("accepts image data URLs and http URLs", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    expect(parseOptionalImageUrl(dataUrl, "type", "format")).toEqual({
      ok: true,
      data: dataUrl,
    });
    const httpUrl = faker.internet.url();
    expect(parseOptionalImageUrl(httpUrl, "type", "format")).toEqual({
      ok: true,
      data: httpUrl,
    });
  });

  it("rejects a non-string and a non-image string", () => {
    expect(parseOptionalImageUrl(12, "type", "format")).toEqual({
      ok: false,
      error: "type",
    });
    expect(parseOptionalImageUrl("not-an-image", "type", "format")).toEqual({
      ok: false,
      error: "format",
    });
  });
});

describe("parseOptionalTrimmedString", () => {
  it("keeps undefined, maps null and blank to null, and trims strings", () => {
    expect(parseOptionalTrimmedString(undefined)).toEqual({
      ok: true,
      data: undefined,
    });
    expect(parseOptionalTrimmedString(null)).toEqual({ ok: true, data: null });
    expect(parseOptionalTrimmedString("   ")).toEqual({ ok: true, data: null });
    const notes = faker.lorem.sentence();
    expect(parseOptionalTrimmedString(` ${notes} `)).toEqual({
      ok: true,
      data: notes,
    });
  });

  it("rejects a non-string value", () => {
    expect(parseOptionalTrimmedString(12)).toEqual({
      ok: false,
      error: "Field must be a string",
    });
  });
});

describe("skipUndefinedOptionalString", () => {
  it("skips missing keys and assigns a trimmed string", () => {
    const sku = faker.string.alphanumeric(8);
    expect(
      skipUndefinedOptionalString(
        { name: "kept" },
        { name: "kept" },
        "sku",
        "SKU must be a string",
        (value) => ({ name: "kept", sku: value })
      )
    ).toEqual({ ok: true, data: { name: "kept" } });
    expect(
      skipUndefinedOptionalString(
        { sku: ` ${sku} ` },
        { name: "kept" },
        "sku",
        "SKU must be a string",
        (value) => ({ name: "kept", sku: value })
      )
    ).toEqual({ ok: true, data: { name: "kept", sku } });
  });
});
