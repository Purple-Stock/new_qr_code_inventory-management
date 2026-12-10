import { faker } from "@faker-js/faker";
import {
  escapeHtml,
  resolveAppUrl,
  wrapTransactionalEmail,
} from "@/lib/email/chrome";

describe("escapeHtml", () => {
  it("escapes markup characters", () => {
    expect(escapeHtml(`<a href="x">A&B's</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;A&amp;B&#39;s&lt;/a&gt;"
    );
  });
});

describe("resolveAppUrl", () => {
  it("trims a provided URL and falls back to production", () => {
    const host = faker.internet.url({ protocol: "https" }).replace(/\/+$/, "");
    expect(resolveAppUrl(` ${host}/ `)).toBe(host);
    expect(resolveAppUrl("")).toBe("https://app.purplestock.com.br");
    expect(resolveAppUrl(null)).toBe("https://app.purplestock.com.br");
  });
});

describe("wrapTransactionalEmail", () => {
  it("embeds the kicker, inner HTML, and year", () => {
    const kicker = faker.lorem.word();
    const inner = `<tr><td>${faker.lorem.word()}</td></tr>`;
    const html = wrapTransactionalEmail({ kicker, innerHtml: inner, year: 2019 });
    expect(html).toContain(kicker);
    expect(html).toContain(inner);
    expect(html).toContain("Purple Stock • 2019");
    expect(
      wrapTransactionalEmail({ kicker, innerHtml: inner, year: 0 })
    ).toContain("Purple Stock • 0");
  });
});
