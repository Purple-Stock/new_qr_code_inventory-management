import { faker } from "@faker-js/faker";
import { sessionTokenParts } from "@/lib/session-token-parts";

describe("sessionTokenParts", () => {
  it("splits payload and signature on the first dot", () => {
    const encodedPayload = faker.string.alphanumeric(24);
    const signature = faker.string.alphanumeric(32);
    expect(sessionTokenParts(`${encodedPayload}.${signature}`)).toEqual({
      encodedPayload,
      signature,
    });
  });

  it("returns null when payload or signature is missing", () => {
    expect(sessionTokenParts("")).toBeNull();
    expect(sessionTokenParts("onlypayload")).toBeNull();
    expect(sessionTokenParts(".signature")).toBeNull();
    expect(sessionTokenParts("payload.")).toBeNull();
  });
});
