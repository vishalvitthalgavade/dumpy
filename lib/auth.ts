import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { getRegularAdminPasswordHash } from "@/lib/db";

export type AdminRole = "regular" | "super";

const COOKIE_NAME = "dumpyard_admin";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function normalizeSecret(value: string) {
  const trimmed = value.trim();
  const first = trimmed.at(0);
  const last = trimmed.at(-1);

  if (
    trimmed.length >= 2 &&
    ((first === '"' && last === '"') || (first === "'" && last === "'"))
  ) {
    return trimmed.slice(1, -1);
  }

  return trimmed;
}

function getSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is not configured.");
  }
  return normalizeSecret(secret);
}

function sign(value: string) {
  return createHmac("sha256", getSecret()).update(value).digest("base64url");
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function hashAdminPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(normalizeSecret(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyHashedPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) {
    return false;
  }
  const derived = scryptSync(normalizeSecret(password), salt, 64);
  const expected = Buffer.from(hexHash, "hex");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export async function getAdminRole(): Promise<AdminRole | null> {
  const cookieStore = await cookies();
  const session = cookieStore.get(COOKIE_NAME)?.value;
  if (!session) {
    return null;
  }

  const parts = session.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [role, expires, signature] = parts;
  if ((role !== "regular" && role !== "super") || !expires || !signature) {
    return null;
  }

  if (Number(expires) < Date.now()) {
    return null;
  }

  if (!safeEqual(signature, sign(`${role}:${expires}`))) {
    return null;
  }

  return role;
}

export async function isAdmin() {
  return (await getAdminRole()) !== null;
}

export async function isSuperAdmin() {
  return (await getAdminRole()) === "super";
}

export async function requireAdmin() {
  const role = await getAdminRole();
  if (!role) {
    throw new Error("Admin access required.");
  }
  return role;
}

export async function requireSuperAdmin() {
  if ((await getAdminRole()) !== "super") {
    throw new Error("Advanced admin access required.");
  }
}

export async function verifyPassword(password: string): Promise<AdminRole | null> {
  const clean = normalizeSecret(password);
  if (!clean) {
    return null;
  }

  const superExpected = normalizeSecret(
    process.env.SUPER_ADMIN_PASSWORD || "mahadumpy123"
  );
  if (safeEqual(clean, superExpected)) {
    return "super";
  }

  try {
    const regularHash = await getRegularAdminPasswordHash();
    if (regularHash) {
      return verifyHashedPassword(clean, regularHash) ? "regular" : null;
    }
  } catch {
    // Fall back to configured default password if settings lookup fails
  }

  const regularDefault = normalizeSecret(
    process.env.ADMIN_PASSWORD || "dumpy123"
  );
  if (safeEqual(clean, regularDefault)) {
    return "regular";
  }

  return null;
}

export async function createAdminSession(role: AdminRole = "regular") {
  const expires = String(Date.now() + SESSION_TTL_SECONDS * 1000);
  const signature = sign(`${role}:${expires}`);
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, `${role}.${expires}.${signature}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS
  });
}

export async function clearAdminSession() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}
