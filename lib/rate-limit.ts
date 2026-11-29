import { createHash } from "crypto";

type Bucket = {
  count: number;
  resetAt: number;
};

declare global {
  var dumpyardRateLimits: Map<string, Bucket> | undefined;
}

function getStore() {
  global.dumpyardRateLimits ??= new Map<string, Bucket>();
  return global.dumpyardRateLimits;
}

export function getClientIpHash(requestHeaders: Headers): string {
  const forwarded = requestHeaders.get("x-forwarded-for");
  const rawIp =
    forwarded?.split(",")[0]?.trim() ||
    requestHeaders.get("x-real-ip") ||
    requestHeaders.get("cf-connecting-ip") ||
    "unknown";
  const salt = process.env.AUTH_SECRET ?? "dumpyard-ratelimit";
  return createHash("sha256").update(`${salt}:${rawIp}`).digest("hex").slice(0, 24);
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const store = getStore();
  const now = Date.now();

  if (store.size > 5000) {
    for (const [entryKey, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(entryKey);
      }
    }
  }

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: Math.ceil(windowMs / 1000)
    };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
  };
}
