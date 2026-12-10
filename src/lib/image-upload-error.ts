export function mapImageUploadError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Image upload failed";
  if (/accessdenied|forbidden|not authorized/i.test(message)) {
    return "Image upload failed: S3 permission denied";
  }
  return message || "Image upload failed";
}
