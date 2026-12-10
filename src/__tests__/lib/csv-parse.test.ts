import { faker } from "@faker-js/faker";
import { parseCsv } from "@/lib/csv-parse";

describe("parseCsv", () => {
  it("splits rows and fields and keeps quoted commas", () => {
    const name = faker.commerce.productName();
    const rows = parseCsv(`name,sku\n"${name}, kit",A-1\n`);
    expect(rows).toEqual([
      ["name", "sku"],
      [`${name}, kit`, "A-1"],
    ]);
  });

  it("treats doubled quotes as an escaped quote", () => {
    expect(parseCsv(`title\n"he said ""hi"""\n`)).toEqual([
      ["title"],
      ['he said "hi"'],
    ]);
    expect(parseCsv('"a""b"')).toEqual([['a"b']]);
    expect(parseCsv('"x"",y"')).toEqual([['x",y']]);
  });

  it("drops a trailing empty row", () => {
    expect(parseCsv("a,b\n")).toEqual([["a", "b"]]);
  });
});
