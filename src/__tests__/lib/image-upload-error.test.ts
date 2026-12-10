import { faker } from "@faker-js/faker";
import { mapImageUploadError } from "@/lib/image-upload-error";

describe("mapImageUploadError", () => {
  it("maps S3 permission failures to a stable message", () => {
    expect(mapImageUploadError(new Error("AccessDenied: PutObject"))).toBe(
      "Image upload failed: S3 permission denied"
    );
    expect(mapImageUploadError(new Error("403 Forbidden"))).toBe(
      "Image upload failed: S3 permission denied"
    );
    expect(mapImageUploadError(new Error("Not authorized"))).toBe(
      "Image upload failed: S3 permission denied"
    );
  });

  it("keeps the original error message for other failures", () => {
    const message = faker.lorem.sentence();
    expect(mapImageUploadError(new Error(message))).toBe(message);
  });

  it("falls back when the value is not an Error", () => {
    expect(mapImageUploadError("nope")).toBe("Image upload failed");
    expect(mapImageUploadError(new Error(""))).toBe("Image upload failed");
  });
});
