import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { getAdminPasswordHash } from "@/lib/db";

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

export async function isAdmin() {
  const cookieStore = await cookies();
  const session = cookieStore.get(COOKIE_NAME)?.value;
  if (!session) {
    return false;
  }

  const [expires, signature] = session.split(".");
  if (!expires || !signature || Number(expires) < Date.now()) {
    return false;
  }

  return safeEqual(signature, sign(expires));
}

export async function requireAdmin() {
  if (!(await isAdmin())) {
    throw new Error("Admin access required.");
  }
}

export function verifyEnvPassword(password: string) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) {
    throw new Error("ADMIN_PASSWORD is not configured.");
  }

  return safeEqual(normalizeSecret(password), normalizeSecret(expected));
}

export async function verifyPassword(password: string): Promise<boolean> {
  try {
    const dbHash = await getAdminPasswordHash();
    if (dbHash) {
      return verifyHashedPassword(password, dbHash);
    }
  } catch {
    // Fall back to environment password if settings query fails during bootstrap
  }
  return verifyEnvPassword(password);
}

export async function createAdminSession() {
  const expires = String(Date.now() + SESSION_TTL_SECONDS * 1000);
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, `${expires}.${sign(expires)}`, {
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
