import { vi } from "vitest";
import {
  getErrorMessage,
  isForeignKeyConstraintError,
  isUniqueConstraintError,
} from "@/lib/error-utils";

describe("error-utils", () => {
  describe("getErrorMessage", () => {
    it("returns error.message when available", () => {
      expect(getErrorMessage(new Error("boom"), "fallback")).toBe("boom");
    });

    it("returns fallback when message is unavailable", () => {
      expect(getErrorMessage({ detail: "oops" }, "fallback")).toBe("fallback");
      expect(getErrorMessage("oops", "fallback")).toBe("fallback");
      expect(getErrorMessage(null, "fallback")).toBe("fallback");
    });
  });

  describe("isUniqueConstraintError", () => {
    it("returns true for sqlite unique constraint error messages", () => {
      expect(
        isUniqueConstraintError(new Error("SQLITE_CONSTRAINT_UNIQUE: users.email"))
      ).toBe(true);
      expect(isUniqueConstraintError(new Error("UNIQUE constraint failed: users.email"))).toBe(
        true
      );
    });

    it("returns false when message does not indicate unique constraint", () => {
      expect(isUniqueConstraintError(new Error("some other failure"))).toBe(false);
      expect(isUniqueConstraintError({ code: "E_FAIL" })).toBe(false);
      expect(isUniqueConstraintError(undefined)).toBe(false);
    });

    it("returns true when drizzle wraps a libsql unique constraint on cause", () => {
      const wrapped = Object.assign(
        new Error("Failed query: insert into company_roles"),
        {
          cause: {
            code: "SQLITE_CONSTRAINT",
            extendedCode: "SQLITE_CONSTRAINT_UNIQUE",
          },
        }
      );
      expect(isUniqueConstraintError(wrapped)).toBe(true);
    });
  });

  describe("isForeignKeyConstraintError", () => {
    it("returns true for sqlite foreign key constraint error messages", () => {
      expect(
        isForeignKeyConstraintError(
          new Error("SQLITE_CONSTRAINT_FOREIGNKEY: team_members.custom_role_id")
        )
      ).toBe(true);
      expect(
        isForeignKeyConstraintError(new Error("FOREIGN KEY constraint failed"))
      ).toBe(true);
    });

    it("returns true when drizzle wraps a libsql foreign key constraint on cause", () => {
      const wrapped = Object.assign(
        new Error("Failed query: delete from company_roles"),
        {
          cause: {
            code: "SQLITE_CONSTRAINT",
            extendedCode: "SQLITE_CONSTRAINT_FOREIGNKEY",
          },
        }
      );
      expect(isForeignKeyConstraintError(wrapped)).toBe(true);
    });

    it("returns false when message does not indicate foreign key constraint", () => {
      expect(
        isForeignKeyConstraintError(new Error("UNIQUE constraint failed"))
      ).toBe(false);
      expect(isForeignKeyConstraintError(undefined)).toBe(false);
    });
  });
});
