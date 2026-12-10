import { buildUniqueCompanySlug, slugifyCompanyName } from "@/lib/db/company-slug";

function fakeSlugTx(takenOnFirstCalls: number, calls = { count: 0 }) {
  return {
    select() {
      return {
        from() {
          return {
            where() {
              return {
                async limit(n: number) {
                  if (n < 1) return [];
                  calls.count += 1;
                  return calls.count <= takenOnFirstCalls ? [{ id: 1 }] : [];
                },
              };
            },
          };
        },
      };
    },
  };
}

describe("slugifyCompanyName", () => {
  it("strips accents, lowercases, and squeezes punctuation", () => {
    expect(slugifyCompanyName("  Galpão São Paulo!!  ")).toBe(
      "galpao-sao-paulo"
    );
  });

  it("returns an empty slug when nothing alphanumeric remains", () => {
    expect(slugifyCompanyName("!!!")).toBe("");
  });
});

describe("buildUniqueCompanySlug", () => {
  it("uses the slugified name on the first free candidate", async () => {
    const slug = await buildUniqueCompanySlug(fakeSlugTx(0) as never, "Acme Ops");
    expect(slug).toBe("acme-ops");
  });

  it("appends a suffix when the base slug is taken", async () => {
    const slug = await buildUniqueCompanySlug(fakeSlugTx(1) as never, "Acme");
    expect(slug).toBe("acme-1");
  });

  it("falls back to company when the name has no slug characters", async () => {
    const slug = await buildUniqueCompanySlug(fakeSlugTx(0) as never, "!!!");
    expect(slug).toBe("company");
  });

  it("uses a timestamp after a thousand collisions", async () => {
    const calls = { count: 0 };
    const slug = await buildUniqueCompanySlug(
      fakeSlugTx(Number.POSITIVE_INFINITY, calls) as never,
      "Acme"
    );
    expect(calls.count).toBe(1000);
    expect(slug).toMatch(/^acme-\d{10,}$/);
  });
});
