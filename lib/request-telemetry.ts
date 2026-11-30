type CachedGeoEntry = {
  location: string;
  countryCode: string;
  timezone: string;
  expiresAt: number;
};

declare global {
  var dumpyardIpGeoCache: Map<string, CachedGeoEntry> | undefined;
}

const GEO_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

export function getGeoCache() {
  global.dumpyardIpGeoCache ??= new Map<string, CachedGeoEntry>();
  return global.dumpyardIpGeoCache;
}

export function sanitizeTelemetry(
  value: string | undefined | null,
  maxLen: number
): string {
  if (!value) return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLen);
}

function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("::ffff:")) {
    return trimmed.slice(7);
  }
  return trimmed;
}

export function getIpAddress(headerStore: Headers): string {
  const candidates = [
    headerStore.get("x-vercel-forwarded-for")?.split(",")[0],
    headerStore.get("cf-connecting-ip"),
    headerStore.get("x-real-ip"),
    headerStore.get("x-forwarded-for")?.split(",")[0]
  ];

  for (const candidate of candidates) {
    if (candidate && candidate.trim()) {
      return normalizeIp(candidate);
    }
  }
  return "unknown";
}

export function isPrivateOrLocalIp(ip: string): boolean {
  if (!ip || ip === "unknown") return true;
  if (ip === "::1" || ip === "127.0.0.1" || ip.startsWith("127.")) return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.")) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  const lower = ip.toLowerCase();
  return (
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe80:")
  );
}

function decodeHeaderValue(raw: string | null): string {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw.replace(/\+/g, " ")).trim();
  } catch {
    return raw.trim();
  }
}

function resolveCountryName(code: string): string {
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper) || upper === "XX" || upper === "T1") {
    return "";
  }
  try {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    return names.of(upper) || upper;
  } catch {
    return upper;
  }
}

export function formatLocationParts(parts: string[]): string {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
  }
  return cleaned.join(", ");
}

export function extractHeaderLocation(
  headerStore: Headers,
  ipAddress: string
): { location: string; countryCode: string; headerTimezone: string } {
  if (ipAddress === "::1" || ipAddress.startsWith("127.")) {
    return { location: "Localhost", countryCode: "", headerTimezone: "" };
  }
  if (isPrivateOrLocalIp(ipAddress) && ipAddress !== "unknown") {
    return { location: "Local Network", countryCode: "", headerTimezone: "" };
  }

  const city = decodeHeaderValue(
    headerStore.get("x-vercel-ip-city") ?? headerStore.get("cf-ipcity")
  );
  const region = decodeHeaderValue(
    headerStore.get("x-vercel-ip-country-region") ?? headerStore.get("cf-region")
  );
  const countryCode = (
    headerStore.get("x-vercel-ip-country") ??
    headerStore.get("cf-ipcountry") ??
    ""
  )
    .trim()
    .toUpperCase()
    .slice(0, 4);
  const headerTimezone = decodeHeaderValue(
    headerStore.get("x-vercel-ip-timezone")
  );
  const countryName = resolveCountryName(countryCode);
  const location = formatLocationParts([city, region, countryName]);

  return { location, countryCode, headerTimezone };
}

export function parseUserAgent(ua: string): {
  browser: string;
  os: string;
  deviceType: string;
} {
  if (!ua) {
    return { browser: "Unknown", os: "Unknown", deviceType: "Desktop" };
  }

  let browser = "Unknown Browser";
  const matchers: [RegExp, string][] = [
    [/EdgA?\/([\d.]+)/, "Edge"],
    [/OPR\/([\d.]+)/, "Opera"],
    [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"],
    [/CriOS\/([\d.]+)/, "Chrome (iOS)"],
    [/FxiOS\/([\d.]+)/, "Firefox (iOS)"],
    [/Firefox\/([\d.]+)/, "Firefox"],
    [/Chrome\/([\d.]+)/, "Chrome"],
    [/Version\/([\d.]+).*Safari\//, "Safari"],
    [/Safari\/([\d.]+)/, "Safari"]
  ];

  for (const [pattern, label] of matchers) {
    const match = ua.match(pattern);
    if (match) {
      const major = match[1]?.split(".")[0];
      browser = major ? `${label} ${major}` : label;
      break;
    }
  }

  let os = "Unknown OS";
  if (/Windows NT 10\.0/.test(ua)) os = "Windows";
  else if (/Windows NT 6\.[1-3]/.test(ua)) os = "Windows";
  else if (/Android ([\d.]+)/.test(ua)) {
    const ver = ua.match(/Android ([\d.]+)/)?.[1]?.split(".")[0];
    os = ver ? `Android ${ver}` : "Android";
  } else if (/iPhone|iPad|iPod/.test(ua)) {
    const ver = ua.match(/OS ([\d_]+)/)?.[1]?.replace(/_/g, ".");
    os = ver ? `iOS ${ver.split(".")[0]}` : "iOS";
  } else if (/Mac OS X ([\d_]+)/.test(ua)) {
    os = "macOS";
  } else if (/CrOS/.test(ua)) {
    os = "ChromeOS";
  } else if (/Linux/.test(ua)) {
    os = "Linux";
  }

  let deviceType = "Desktop";
  if (
    /iPad|Tablet|PlayBook|Silk/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua))
  ) {
    deviceType = "Tablet";
  } else if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) {
    deviceType = "Mobile";
  }

  return { browser, os, deviceType };
}

export async function lookupIpGeoCached(ipAddress: string): Promise<{
  location: string;
  countryCode: string;
  timezone: string;
} | null> {
  if (isPrivateOrLocalIp(ipAddress)) {
    return null;
  }

  const cache = getGeoCache();
  const cached = cache.get(ipAddress);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      location: cached.location,
      countryCode: cached.countryCode,
      timezone: cached.timezone
    };
  }

  try {
    const response = await fetch(
      `https://ipwho.is/${encodeURIComponent(ipAddress)}`,
      {
        signal: AbortSignal.timeout(2000),
        headers: { Accept: "application/json" }
      }
    );
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as {
      success?: boolean;
      city?: string;
      region?: string;
      country?: string;
      country_code?: string;
      timezone?: { id?: string };
    };
    if (!data.success) {
      return null;
    }

    const location = formatLocationParts([
      data.city ?? "",
      data.region ?? "",
      data.country ?? ""
    ]);
    const countryCode = (data.country_code ?? "")
      .trim()
      .toUpperCase()
      .slice(0, 4);
    const timezone = (data.timezone?.id ?? "").trim().slice(0, 80);

    if (!location && !countryCode && !timezone) {
      return null;
    }

    if (cache.size > 2000) {
      cache.clear();
    }
    cache.set(ipAddress, {
      location,
      countryCode,
      timezone,
      expiresAt: Date.now() + GEO_CACHE_TTL_MS
    });

    return { location, countryCode, timezone };
  } catch {
    return null;
  }
}

export function extractRequestTelemetry(headerStore: Headers) {
  const userAgent = sanitizeTelemetry(headerStore.get("user-agent"), 400);
  const ipAddress = getIpAddress(headerStore);
  const { location: headerLoc, countryCode: headerCountry, headerTimezone } =
    extractHeaderLocation(headerStore, ipAddress);

  const cachedGeo =
    !headerLoc && !isPrivateOrLocalIp(ipAddress)
      ? getGeoCache().get(ipAddress)
      : undefined;
  const activeGeo =
    cachedGeo && cachedGeo.expiresAt > Date.now() ? cachedGeo : undefined;

  const parsedUa = parseUserAgent(userAgent);
  const language = sanitizeTelemetry(
    headerStore.get("accept-language")?.split(",")[0],
    32
  );

  return {
    ipAddress,
    location: headerLoc || activeGeo?.location || "",
    countryCode: headerCountry || activeGeo?.countryCode || "",
    timezone: activeGeo?.timezone || headerTimezone || "",
    browser: parsedUa.browser,
    os: parsedUa.os,
    deviceType: parsedUa.deviceType,
    userAgent,
    language
  };
}
