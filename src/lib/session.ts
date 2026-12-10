import { createHmac, timingSafeEqual } from "crypto";
import type { NextRequest, NextResponse } from "next/server";
import {
  getSessionSecret,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/session-secret";
import { sessionTokenParts } from "@/lib/session-token-parts";

export { SESSION_COOKIE_NAME };

type SessionPayload = {
  userId: number;
  exp: number;
};

function sign(value: string): string {
  return createHmac("sha256", getSessionSecret()).update(value).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const aBuffer = Buffer.from(a);
  const bBuffer = Buffer.from(b);
  if (aBuffer.length !== bBuffer.length) {
    return false;
  }
  return timingSafeEqual(aBuffer, bBuffer);
}

export function createSessionToken(userId: number): string {
  const payload: SessionPayload = {
    userId,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = sign(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

function parseSessionPayload(encodedPayload: string): SessionPayload | null {
  try {
    const json = Buffer.from(encodedPayload, "base64url").toString("utf8");
    return JSON.parse(json) as SessionPayload;
  } catch {
    return null;
  }
}

function isLiveSessionPayload(payload: SessionPayload): boolean {
  if (!payload.userId || !payload.exp) {
    return false;
  }
  return payload.exp >= Math.floor(Date.now() / 1000);
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = sessionTokenParts(token);
  if (!parts) {
    return null;
  }
  if (!safeEqual(parts.signature, sign(parts.encodedPayload))) {
    return null;
  }
  const payload = parseSessionPayload(parts.encodedPayload);
  if (!payload) {
    return null;
  }
  if (!isLiveSessionPayload(payload)) {
    return null;
  }
  return payload;
}

export function getUserIdFromSessionToken(token: string | undefined): number | null {
  if (!token) {
    return null;
  }
  return verifySessionToken(token)?.userId ?? null;
}

export function getUserIdFromSessionCookie(request: NextRequest): number | null {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  return getUserIdFromSessionToken(token);
}

export function setSessionCookie(response: NextResponse, userId: number) {
  const token = createSessionToken(userId);
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
