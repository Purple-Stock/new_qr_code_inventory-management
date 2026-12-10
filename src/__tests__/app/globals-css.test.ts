import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

describe("app chrome CSS", () => {
  it("paints scrollbars with brand purple #6B21A8", () => {
    expect(css).toMatch(/scrollbar-color:\s*#6B21A8\b/);
    expect(css).toMatch(/::-webkit-scrollbar-thumb\s*\{[^}]*#6B21A8/s);
  });
});
