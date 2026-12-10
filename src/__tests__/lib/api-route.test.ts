import { describe, expect, it } from "vitest";
import { faker } from "@faker-js/faker";
import { binaryResponse, jsonFromService, parseRouteParamId, parseRouteParamIds } from "@/lib/api-route";
import { validationServiceError } from "@/lib/services/errors";

describe("api-route utils", () => {
  describe("parseRouteParamId", () => {
    it("parses valid integer strings", () => {
      expect(parseRouteParamId("123")).toBe(123);
      expect(parseRouteParamId("0010")).toBe(10);
    });

    it("returns null for invalid numeric strings", () => {
      expect(parseRouteParamId("abc")).toBeNull();
      expect(parseRouteParamId("")).toBeNull();
    });
  });

  describe("parseRouteParamIds", () => {
    it("parses multiple ids while preserving keys", () => {
      expect(parseRouteParamIds({ teamId: "12", itemId: "003" })).toEqual({
        teamId: 12,
        itemId: 3,
      });
    });

    it("returns null for invalid values", () => {
      expect(parseRouteParamIds({ teamId: "x", itemId: "9" })).toEqual({
        teamId: null,
        itemId: 9,
      });
    });
  });

  describe("jsonFromService", () => {
    it("maps a successful service result to a json body", async () => {
      const name = faker.commerce.productName();
      const response = jsonFromService({ ok: true, data: { name } }, (data) => ({ item: data }));
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ item: { name } });
    });

    it("maps a failed service result to the service error payload", async () => {
      const error = validationServiceError("Barcode is required");
      const response = jsonFromService({ ok: false, error }, () => ({ skipped: true }));
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ error: "Barcode is required" });
    });
  });

  describe("binaryResponse", () => {
    it("returns the raw bytes with content type and a long public cache", async () => {
      const body = Uint8Array.from([0xff, 0xd8, 0xff]);
      const response = binaryResponse(body, "image/jpeg");

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/jpeg");
      expect(response.headers.get("cache-control")).toContain("public");
      expect(response.headers.get("cache-control")).toContain("max-age=31536000");
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
    });
  });
});
