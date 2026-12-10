import type { NextRequest } from "next/server";
import { getSessionSecret, SESSION_COOKIE_NAME } from "@/lib/session-secret";
import { sessionTokenParts } from "@/lib/session-token-parts";

type SessionPayload = {
  userId: number;
  exp: number;
};

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sign(value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(getSessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value)
  );
  return new Uint8Array(signature);
}

function decodeSignatureBytes(signature: string): Uint8Array | null {
  try {
    return base64UrlToBytes(signature);
  } catch {
    return null;
  }
}

async function sessionSignatureMatches(
  encodedPayload: string,
  signature: string
): Promise<boolean> {
  const given = decodeSignatureBytes(signature);
  if (!given) {
    return false;
  }
  const expected = await sign(encodedPayload);
  return timingSafeEqual(given, expected);
}

function parseSessionPayload(encodedPayload: string): SessionPayload | null {
  try {
    const json = new TextDecoder().decode(base64UrlToBytes(encodedPayload));
    return JSON.parse(json) as SessionPayload;
  } catch {
    return null;
  }
}

function liveSessionUserId(payload: SessionPayload | null): number | null {
  if (!payload) {
    return null;
  }
  if (!payload.userId || !payload.exp) {
    return null;
  }
  if (payload.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return payload.userId;
}

export async function getUserIdFromSessionTokenEdge(
  token: string | undefined
): Promise<number | null> {
  if (!token) {
    return null;
  }
  const parts = sessionTokenParts(token);
  if (!parts) {
    return null;
  }
  if (!(await sessionSignatureMatches(parts.encodedPayload, parts.signature))) {
    return null;
  }
  return liveSessionUserId(parseSessionPayload(parts.encodedPayload));
}

export async function getUserIdFromSessionCookieEdge(
  request: NextRequest
): Promise<number | null> {
  return getUserIdFromSessionTokenEdge(
    request.cookies.get(SESSION_COOKIE_NAME)?.value
  );
}
