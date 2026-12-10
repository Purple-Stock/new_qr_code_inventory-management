import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { ERROR_CODES } from "@/lib/errors";
import {
  internalServiceError,
  notFoundServiceError,
  validationServiceError,
} from "@/lib/services/errors";
import type { ServiceResult } from "@/lib/services/types";

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 8000;
const COMPRESSED_MAX_WIDTH = 1200;
const COMPRESSED_QUALITY = 0.8;
const UPLOAD_MAX_RETRIES = 3;
const UPLOAD_RETRY_DELAY_MS = 500;

type UploadInput = {
  teamId: number;
  dataUrl: string;
  runtimeHost?: string | null;
};

function parseDataUrl(dataUrl: string): { mimeType: string; bytes: Uint8Array; extension: string; originalSize: number } {
  const matches = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!matches) {
    throw new Error("Invalid image data URL");
  }

  const mimeType = matches[1];
  const base64 = matches[2];
  const bytes = Buffer.from(base64, "base64");
  const originalSize = bytes.length;
  const extension = mimeType.split("/")[1]?.replace("jpeg", "jpg") || "bin";

  return { mimeType, bytes, extension, originalSize };
}

function validateImageType(mimeType: string): void {
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new Error(`Invalid image type. Allowed: ${ALLOWED_MIME_TYPES.join(", ")}`);
  }
}

function validateImageSize(size: number): void {
  if (size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error(`Image too large. Maximum size: ${MAX_IMAGE_SIZE_BYTES / 1024 / 1024}MB`);
  }
}

async function validateImageDimensions(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  try {
    const { default: sharp } = await import("sharp");
    const buffer = Buffer.from(bytes);
    const metadata = await sharp(buffer).metadata();

    const width = metadata.width || 0;
    const height = metadata.height || 0;

    if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
      throw new Error(`Image dimensions too large. Maximum: ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION}px`);
    }

    return { width, height };
  } catch {
    // If the runtime cannot read image metadata (e.g. limited codec support),
    // keep the upload flow running and rely on file-size validation.
    return { width: 0, height: 0 };
  }
}

async function compressImage(
  bytes: Uint8Array,
  mimeType: string,
  maxWidth: number,
  quality: number
): Promise<Uint8Array> {
  try {
    const { default: sharp } = await import("sharp");
    const buffer = Buffer.from(bytes);

    const metadata = await sharp(buffer).metadata();
    const originalWidth = metadata.width || maxWidth;

    if (originalWidth <= maxWidth) {
      return bytes;
    }

    const ratio = maxWidth / originalWidth;
    const resized = await sharp(buffer)
      .resize(Math.round(originalWidth * ratio), undefined, { withoutEnlargement: true })
      .toFormat(getSharpFormat(mimeType), { quality: Math.round(quality * 100) })
      .toBuffer();

    return new Uint8Array(resized);
  } catch {
    return bytes;
  }
}

function getSharpFormat(mimeType: string): "jpeg" | "png" | "webp" | "gif" | "avif" {
  switch (mimeType) {
    case "image/jpeg":
      return "jpeg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/avif":
      return "avif";
    default:
      return "jpeg";
  }
}

function resolvePublicUrl(params: {
  bucket: string;
  region: string;
  endpoint?: string;
  key: string;
}): string {
  const baseUrlFromEnv = resolveEnv("S3_PUBLIC_BASE_URL");
  if (baseUrlFromEnv) {
    return `${baseUrlFromEnv.replace(/\/$/, "")}/${params.key}`;
  }

  if (params.endpoint) {
    return `${params.endpoint.replace(/\/$/, "")}/${params.bucket}/${params.key}`;
  }

  return `https://${params.bucket}.s3.${params.region}.amazonaws.com/${params.key}`;
}

export function getTeamLabelLogoPublicUrlPrefix(runtimeHost?: string | null): string | null {
  const baseUrlFromEnv = resolveEnv("S3_PUBLIC_BASE_URL", runtimeHost);
  if (baseUrlFromEnv) {
    return baseUrlFromEnv.replace(/\/$/, "");
  }

  const bucket = resolveBucketName(runtimeHost);
  if (!bucket) {
    return null;
  }

  const region = resolveAwsRegion();
  const endpoint =
    process.env.S3_ENDPOINT?.trim() || process.env.AWS_S3_ENDPOINT?.trim() || undefined;

  if (endpoint) {
    return `${endpoint.replace(/\/$/, "")}/${bucket}`;
  }

  return `https://${bucket}.s3.${region}.amazonaws.com`;
}

export function isTrustedTeamLabelLogoUrl(url: string, runtimeHost?: string | null): boolean {
  const prefix = getTeamLabelLogoPublicUrlPrefix(runtimeHost);
  if (!prefix) {
    return false;
  }

  try {
    return new URL(url).href.startsWith(`${prefix}/`);
  } catch {
    return false;
  }
}

function resolveAwsRegion(): string {
  return (
    process.env.AWS_REGION?.trim() ||
    process.env.AWS_DEFAULT_REGION?.trim() ||
    "us-east-1"
  );
}

function envOrAwsCredential(
  s3Key: string,
  awsKey: string,
  runtimeHost?: string | null
): string | undefined {
  return resolveEnv(s3Key, runtimeHost) || process.env[awsKey]?.trim();
}

function withOptionalSessionToken(
  accessKeyId: string,
  secretAccessKey: string,
  sessionToken: string | undefined
): { accessKeyId: string; secretAccessKey: string; sessionToken?: string } {
  if (!sessionToken) {
    return { accessKeyId, secretAccessKey };
  }
  return { accessKeyId, secretAccessKey, sessionToken };
}

function resolveS3Credentials(runtimeHost?: string | null):
  | { accessKeyId: string; secretAccessKey: string; sessionToken?: string }
  | undefined {
  const accessKeyId = envOrAwsCredential("S3_ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID", runtimeHost);
  const secretAccessKey = envOrAwsCredential(
    "S3_SECRET_ACCESS_KEY",
    "AWS_SECRET_ACCESS_KEY",
    runtimeHost
  );
  const sessionToken = envOrAwsCredential("S3_SESSION_TOKEN", "AWS_SESSION_TOKEN", runtimeHost);
  if (!accessKeyId || !secretAccessKey) {
    return undefined;
  }
  return withOptionalSessionToken(accessKeyId, secretAccessKey, sessionToken);
}

function resolveS3Endpoint(): string | undefined {
  return process.env.S3_ENDPOINT?.trim() || process.env.AWS_S3_ENDPOINT?.trim() || undefined;
}

function resolveAmplifyBranchName(): string {
  return (process.env.AWS_BRANCH || process.env.AMPLIFY_BRANCH || "").trim().toUpperCase();
}

function resolveHostBranchName(runtimeHost?: string | null): string {
  const host = (runtimeHost || "").trim().toLowerCase();
  if (!host) {
    return "";
  }
  if (host.includes("staging.")) {
    return "DEVELOP";
  }
  if (host.includes("app.")) {
    return "MAIN";
  }
  return "";
}

function resolveHostedDefaultByDomain(
  key: string,
  runtimeHost?: string | null
): string | undefined {
  const branch = resolveHostBranchName(runtimeHost);
  if (branch === "DEVELOP") {
    const defaults: Record<string, string> = {
      S3_BUCKET: "purplestock-staging-840298254452",
      S3_PUBLIC_BASE_URL:
        "https://purplestock-staging-840298254452.s3.us-east-1.amazonaws.com",
      S3_ROOT_FOLDER: "purplestock",
      S3_ENV_FOLDER: "staging",
      S3_ITEM_IMAGES_FOLDER: "item-images",
      S3_TEAM_LABEL_LOGOS_FOLDER: "team-label-logos",
    };
    return defaults[key];
  }
  if (branch === "MAIN") {
    const defaults: Record<string, string> = {
      S3_BUCKET: "purplestock-prod-840298254452",
      S3_PUBLIC_BASE_URL:
        "https://purplestock-prod-840298254452.s3.us-east-1.amazonaws.com",
      S3_ROOT_FOLDER: "purplestock",
      S3_ENV_FOLDER: "prod",
      S3_ITEM_IMAGES_FOLDER: "item-images",
      S3_TEAM_LABEL_LOGOS_FOLDER: "team-label-logos",
    };
    return defaults[key];
  }
  return undefined;
}

function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

function resolveBranchScopedEnv(
  key: string,
  branch: string
): string | undefined {
  const branchScoped = envValue(`${key}_${branch}`);
  if (branchScoped) {
    return branchScoped;
  }
  if (branch === "DEVELOP") {
    return envValue(`${key}_STAGING`);
  }
  if (branch === "MAIN") {
    return envValue(`${key}_PROD`);
  }
  return undefined;
}

function resolveEnv(key: string, runtimeHost?: string | null): string | undefined {
  const direct = envValue(key);
  if (direct) {
    return direct;
  }

  const branch = resolveHostBranchName(runtimeHost) || resolveAmplifyBranchName();
  if (!branch) {
    return undefined;
  }

  return (
    resolveBranchScopedEnv(key, branch) ||
    resolveHostedDefaultByDomain(key, runtimeHost)
  );
}

function deriveBucketFromPublicBaseUrl(runtimeHost?: string | null): string | undefined {
  const baseUrl = resolveEnv("S3_PUBLIC_BASE_URL", runtimeHost);
  if (!baseUrl) {
    return undefined;
  }

  try {
    const url = new URL(baseUrl);
    const hostMatch = url.hostname.match(/^([^.]+)\.s3[.-]/i);
    if (hostMatch?.[1]) {
      return hostMatch[1];
    }

    const pathSegments = url.pathname.split("/").filter(Boolean);
    if (pathSegments[0] === "api" && pathSegments[1] === "storage") {
      return undefined;
    }

    if (pathSegments[0]) {
      return pathSegments[0];
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function resolveBucketName(runtimeHost?: string | null): string | undefined {
  return resolveEnv("S3_BUCKET", runtimeHost) || deriveBucketFromPublicBaseUrl(runtimeHost);
}

function shouldUseS3(runtimeHost?: string | null): boolean {
  return Boolean(resolveBucketName(runtimeHost));
}

function normalizeFolderSegment(value: string): string {
  return value
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\s+/g, "-");
}

function utcDatePathSegments(now: Date): string[] {
  return [
    String(now.getUTCFullYear()),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0"),
  ];
}

function datedObjectFileName(
  now: Date,
  randomToken: string | undefined,
  extension: string
): string {
  const token = (randomToken || crypto.randomUUID()).slice(0, 12);
  const suffix = extension.replace(/^\./, "");
  return `${now.getTime()}-${token}.${suffix}`;
}

function buildDatedTeamObjectKey(params: {
  teamId: number;
  folder: string;
  extension: string;
  runtimeHost?: string | null;
  now?: Date;
  randomToken?: string;
}): string {
  const now = params.now ?? new Date();
  const rootFolder = normalizeFolderSegment(
    resolveEnv("S3_ROOT_FOLDER", params.runtimeHost) || "purplestock"
  );
  const envFolder = normalizeFolderSegment(
    resolveEnv("S3_ENV_FOLDER", params.runtimeHost) || process.env.NODE_ENV || "dev"
  );

  return [
    rootFolder,
    envFolder,
    "teams",
    String(params.teamId),
    params.folder,
    ...utcDatePathSegments(now),
    datedObjectFileName(now, params.randomToken, params.extension),
  ].join("/");
}

type DatedTeamObjectKeyInput = {
  teamId: number;
  extension: string;
  runtimeHost?: string | null;
  now?: Date;
  randomToken?: string;
};

function datedFolderFromEnv(
  envName: string,
  fallback: string,
  runtimeHost?: string | null
): string {
  return normalizeFolderSegment(resolveEnv(envName, runtimeHost) || fallback);
}

function datedTeamObjectKey(
  params: DatedTeamObjectKeyInput,
  envName: string,
  fallback: string
): string {
  return buildDatedTeamObjectKey({
    ...params,
    folder: datedFolderFromEnv(envName, fallback, params.runtimeHost),
  });
}

export function buildItemImageS3Key(params: DatedTeamObjectKeyInput): string {
  return datedTeamObjectKey(params, "S3_ITEM_IMAGES_FOLDER", "item-images");
}

const STORAGE_OBJECT_FOLDERS = new Set(["item-images", "team-label-logos"]);
const STORAGE_OBJECT_SEGMENT = /^[A-Za-z0-9._-]+$/;

function hasUnsafeStorageSegment(segments: string[]): boolean {
  return segments.some(
    (segment) => !segment || segment === "." || segment === ".."
  );
}

function isTeamStorageObjectKey(segments: string[]): boolean {
  if (segments.length < 6) {
    return false;
  }
  if (segments[0] !== "purplestock") {
    return false;
  }
  if (segments[1] !== "prod" && segments[1] !== "staging") {
    return false;
  }
  if (segments[2] !== "teams" || !/^\d+$/.test(segments[3])) {
    return false;
  }
  if (!STORAGE_OBJECT_FOLDERS.has(segments[4])) {
    return false;
  }
  return segments.slice(5).every((segment) => STORAGE_OBJECT_SEGMENT.test(segment));
}

export function parseStorageObjectKey(segments: string[]): string | null {
  if (!Array.isArray(segments) || hasUnsafeStorageSegment(segments)) {
    return null;
  }
  if (!isTeamStorageObjectKey(segments)) {
    return null;
  }
  return segments.join("/");
}

function createObjectStoreClient(runtimeHost?: string | null): S3Client {
  const region = resolveAwsRegion();
  const endpoint = resolveS3Endpoint();
  const forcePathStyle =
    (process.env.S3_FORCE_PATH_STYLE || process.env.AWS_S3_FORCE_PATH_STYLE) === "true";
  const credentials = resolveS3Credentials(runtimeHost);

  return new S3Client({
    region,
    endpoint,
    forcePathStyle,
    ...(credentials ? { credentials } : {}),
  });
}

function isMissingObjectError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const named = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return named.name === "NoSuchKey" || named.$metadata?.httpStatusCode === 404;
}

export async function getStoredObject(params: {
  keySegments: string[];
  runtimeHost?: string | null;
}): Promise<ServiceResult<{ body: Uint8Array; contentType: string }>> {
  const key = parseStorageObjectKey(params.keySegments);
  if (!key) {
    return { ok: false, error: validationServiceError("Invalid storage object key") };
  }

  const bucket = resolveBucketName(params.runtimeHost);
  if (!bucket) {
    return { ok: false, error: internalServiceError("Object storage is not configured") };
  }

  try {
    const response = await createObjectStoreClient(params.runtimeHost).send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );

    if (!response.Body || typeof response.Body.transformToByteArray !== "function") {
      return { ok: false, error: internalServiceError("Object storage returned an empty body") };
    }

    return {
      ok: true,
      data: {
        body: await response.Body.transformToByteArray(),
        contentType: response.ContentType?.trim() || "application/octet-stream",
      },
    };
  } catch (error) {
    if (isMissingObjectError(error)) {
      return {
        ok: false,
        error: notFoundServiceError(ERROR_CODES.STORAGE_OBJECT_NOT_FOUND, "Storage object not found"),
      };
    }

    return { ok: false, error: internalServiceError("Failed to read storage object") };
  }
}

export function buildTeamLabelLogoS3Key(params: DatedTeamObjectKeyInput): string {
  return datedTeamObjectKey(params, "S3_TEAM_LABEL_LOGOS_FOLDER", "team-label-logos");
}

function envFlag(name: string): string {
  return process.env[name] || "";
}

function productionS3Diagnostics(runtimeHost?: string | null) {
  return {
    runtimeHost: runtimeHost || "",
    awsBranch: envFlag("AWS_BRANCH"),
    amplifyBranch: envFlag("AMPLIFY_BRANCH"),
    hasS3Bucket: Boolean(process.env.S3_BUCKET),
    hasS3BucketDevelop: Boolean(process.env.S3_BUCKET_DEVELOP),
    hasS3BucketMain: Boolean(process.env.S3_BUCKET_MAIN),
  };
}

function passthroughDataUrlIfS3Disabled(
  runtimeHost: string | null | undefined,
  dataUrl: string
): string | null {
  if (shouldUseS3(runtimeHost)) {
    return null;
  }
  if (process.env.NODE_ENV !== "production") {
    return dataUrl;
  }
  throw new Error(
    `S3_BUCKET is required in production for image uploads | diagnostics=${JSON.stringify(productionS3Diagnostics(runtimeHost))}`
  );
}

async function maybeCompressUploadBytes(
  bytes: Uint8Array,
  mimeType: string,
  originalSize: number
): Promise<Uint8Array> {
  if (originalSize <= 1024 * 1024) {
    return bytes;
  }
  return compressImage(bytes, mimeType, COMPRESSED_MAX_WIDTH, COMPRESSED_QUALITY);
}

function asError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }
  return new Error(String(err));
}

async function delayUploadRetry(attempt: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, UPLOAD_RETRY_DELAY_MS * attempt));
}

async function putObjectWithRetries(params: {
  client: S3Client;
  bucket: string;
  key: string;
  body: Uint8Array;
  contentType: string;
}): Promise<void> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= UPLOAD_MAX_RETRIES; attempt++) {
    try {
      await params.client.send(
        new PutObjectCommand({
          Bucket: params.bucket,
          Key: params.key,
          Body: params.body,
          ContentType: params.contentType,
        })
      );
      return;
    } catch (err) {
      lastError = asError(err);
      if (attempt < UPLOAD_MAX_RETRIES) {
        await delayUploadRetry(attempt);
      }
    }
  }
  throw lastError;
}

async function uploadTeamImageToS3(params: {
  teamId: number;
  dataUrl: string;
  runtimeHost?: string | null;
  keyBuilder: (args: { teamId: number; extension: string; runtimeHost?: string | null }) => string;
}): Promise<string> {
  const { mimeType, bytes, extension, originalSize } = parseDataUrl(params.dataUrl);

  validateImageType(mimeType);
  validateImageSize(originalSize);

  const passthrough = passthroughDataUrlIfS3Disabled(params.runtimeHost, params.dataUrl);
  if (passthrough) {
    return passthrough;
  }

  await validateImageDimensions(bytes);

  const bucket = resolveBucketName(params.runtimeHost)!;
  const key = params.keyBuilder({
    teamId: params.teamId,
    extension,
    runtimeHost: params.runtimeHost,
  });

  await putObjectWithRetries({
    client: createObjectStoreClient(params.runtimeHost),
    bucket,
    key,
    body: await maybeCompressUploadBytes(bytes, mimeType, originalSize),
    contentType: mimeType,
  });

  return resolvePublicUrl({
    bucket,
    region: resolveAwsRegion(),
    endpoint: resolveS3Endpoint(),
    key,
  });
}

function uploadWithKeyBuilder(
  keyBuilder: (args: {
    teamId: number;
    extension: string;
    runtimeHost?: string | null;
  }) => string
) {
  return (input: UploadInput) =>
    uploadTeamImageToS3({ ...input, keyBuilder });
}

export const uploadItemImageToS3 = uploadWithKeyBuilder(buildItemImageS3Key);
export const uploadTeamLabelLogoToS3 = uploadWithKeyBuilder(buildTeamLabelLogoS3Key);
