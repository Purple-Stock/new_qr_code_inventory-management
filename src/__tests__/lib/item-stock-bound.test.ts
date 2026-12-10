import { faker } from "@faker-js/faker";
import {
  formatStockBoundInput,
  parseNonNegativeStockBound,
} from "@/lib/item-stock-bound";

describe("parseNonNegativeStockBound", () => {
  it("maps blank to null and keeps a finite non-negative number", () => {
    expect(parseNonNegativeStockBound("  ")).toEqual({ ok: true, value: null });
    const value = faker.number.int({ min: 0, max: 80 });
    expect(parseNonNegativeStockBound(` ${value} `)).toEqual({
      ok: true,
      value,
    });
  });

  it("rejects a negative or non-numeric value", () => {
    expect(parseNonNegativeStockBound("-1")).toEqual({ ok: false });
    expect(parseNonNegativeStockBound("nope")).toEqual({ ok: false });
  });
});

describe("formatStockBoundInput", () => {
  it("renders empty for null and optional zero", () => {
    expect(formatStockBoundInput(null, false)).toBe("");
    expect(formatStockBoundInput(0, true)).toBe("");
    expect(formatStockBoundInput(0, false)).toBe("0");
    expect(formatStockBoundInput(4, true)).toBe("4");
  });
});
