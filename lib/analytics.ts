import { createHash } from "crypto";
import { revalidateTag, unstable_cache } from "next/cache";
import { cookies, headers } from "next/headers";
import { queryDatabase } from "@/lib/db";

export const VISITOR_SESSION_COOKIE = "dumpyard_visitor";
export const VISITOR_SESSION_MAX_AGE = 60 * 60 * 24 * 365;
const SESSION_UNIQUE_WINDOW_MINUTES = 30;
const PAGE_VIEW_DEDUPE_SECONDS = 20;
const ACTIVE_VISITOR_WINDOW_SECONDS = 15;

const BOT_USER_AGENT_PATTERN =
  /bot|crawl|spider|slurp|mediapartners|bingpreview|facebookexternalhit|whatsapp|telegram|discord|twitterbot|linkedinbot|slackbot|headlesschrome|lighthouse|curl\/|wget\/|python-requests|go-http-client|uptime|pingdom|monitoring/i;

export function isBotRequest(userAgent: string | null | undefined): boolean {
  if (!userAgent) return true;
  return BOT_USER_AGENT_PATTERN.test(userAgent);
}

export type AnalyticsEventType = "view" | "download" | "copy";

export type AnalyticsSummary = {
  totalVisitors: number;
  todayVisitors: number;
  activeVisitors: number;
  uniqueContentViews: number;
  pageViews: number;
  totalDownloads: number;
  totalCopies: number;
};

export type ContentAnalytics = {
  totalViews: number;
  uniqueViews: number;
  downloads: number;
  copies: number;
  lastViewed: string | null;
};

export type TopContentAnalytics = ContentAnalytics & {
  id: string;
  title: string;
};

export type TimeSeriesPoint = {
  date: string;
  label: string;
  visitors: number;
  views: number;
  downloads: number;
  copies: number;
};

export type RecentVisitorItem = {
  id: string;
  sessionLabel: string;
  ipAddress: string;
  location: string;
  countryCode: string;
  browser: string;
  os: string;
  deviceType: string;
  timezone: string;
  utcOffset: string;
  language: string;
  screenSize: string;
  referrer: string;
  lastPath: string;
  firstSeenAt: string;
  lastSeenAt: string;
  uniqueVisitCount: number;
  returnVisitCount: number;
  isActive: boolean;
  pageCount: number;
  downloadCount: number;
  copyCount: number;
  eventCount: number;
};

export type AnalyticsRange = "today" | "7d" | "30d" | "90d" | "custom";

export type VisitorClientTelemetry = {
  timezone?: string;
  utcOffset?: string;
  language?: string;
  screenSize?: string;
  referrer?: string;
};

export type PreparedVisitContext = {
  path: string;
  visitorKey: string;
  ipHash: string;
  ipAddress: string;
  location: string;
  countryCode: string;
  browser: string;
  os: string;
  deviceType: string;
  userAgent: string;
  timezone: string;
  utcOffset: string;
  language: string;
  screenSize: string;
  referrer: string;
  userAgentHash: string;
  sessionId: string;
  isNewSession: boolean;
};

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

function getGeoCache() {
  global.dumpyardIpGeoCache ??= new Map<string, CachedGeoEntry>();
  return global.dumpyardIpGeoCache;
}

function hashValue(value: string) {
  const salt = process.env.AUTH_SECRET ?? "dumpyard-analytics";
  return createHash("sha256").update(`${salt}:${value}`).digest("hex");
}

function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("::ffff:")) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function getIpAddress(headerStore: Headers): string {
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

function formatLocationParts(parts: string[]): string {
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

function extractHeaderLocation(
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
  const headerTimezone = decodeHeaderValue(headerStore.get("x-vercel-ip-timezone"));
  const countryName = resolveCountryName(countryCode);
  const location = formatLocationParts([city, region, countryName]);

  return { location, countryCode, headerTimezone };
}

function parseUserAgent(ua: string): {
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
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    deviceType = "Tablet";
  } else if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) {
    deviceType = "Mobile";
  }

  return { browser, os, deviceType };
}

function sanitizeTelemetry(value: string | undefined, maxLen: number): string {
  if (!value) return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLen);
}

export async function prepareVisitorContext(
  path: string,
  telemetry?: VisitorClientTelemetry
): Promise<PreparedVisitContext> {
  const headerStore = await headers();
  const cookieStore = await cookies();
  const existingSession = cookieStore.get(VISITOR_SESSION_COOKIE)?.value;

  const userAgent = sanitizeTelemetry(headerStore.get("user-agent") ?? "", 400);
  const ipAddress = getIpAddress(headerStore);
  const ipHash = hashValue(ipAddress);
  const userAgentHash = hashValue(userAgent || "unknown");

  const { location: headerLoc, countryCode: headerCountry, headerTimezone } =
    extractHeaderLocation(headerStore, ipAddress);

  const cachedGeo =
    !headerLoc && !isPrivateOrLocalIp(ipAddress)
      ? getGeoCache().get(ipAddress)
      : undefined;
  const activeGeo =
    cachedGeo && cachedGeo.expiresAt > Date.now() ? cachedGeo : undefined;

  const location = headerLoc || activeGeo?.location || "";
  const countryCode = headerCountry || activeGeo?.countryCode || "";
  const parsedUa = parseUserAgent(userAgent);

  const timezone =
    sanitizeTelemetry(telemetry?.timezone, 80) ||
    activeGeo?.timezone ||
    headerTimezone ||
    "";
  const utcOffset = sanitizeTelemetry(telemetry?.utcOffset, 24);
  const language = sanitizeTelemetry(
    telemetry?.language ||
      headerStore.get("accept-language")?.split(",")[0] ||
      "",
    32
  );
  const screenSize = sanitizeTelemetry(telemetry?.screenSize, 32);
  const referrer = sanitizeTelemetry(telemetry?.referrer, 240);

  // Use cookie session when present; otherwise fall back to a deterministic
  // IP+UA digest so concurrent requests, cookie blockers, or incognito reloads
  // on the same device do not inflate unique visitor counts.
  const isNewSession = !existingSession;
  const sessionId =
    existingSession || hashValue(`fallback:${ipHash}:${userAgentHash}`);
  const visitorKey = hashValue(`session:${sessionId}`);

  return {
    path,
    visitorKey,
    ipHash,
    ipAddress,
    location,
    countryCode,
    browser: parsedUa.browser,
    os: parsedUa.os,
    deviceType: parsedUa.deviceType,
    userAgent,
    timezone,
    utcOffset,
    language,
    screenSize,
    referrer,
    userAgentHash,
    sessionId,
    isNewSession
  };
}

export async function resolveVisitorGeoFallback(
  visitorKey: string,
  ipAddress: string
): Promise<void> {
  if (isPrivateOrLocalIp(ipAddress)) {
    return;
  }

  const cache = getGeoCache();
  let geo = cache.get(ipAddress);
  if (!geo || geo.expiresAt <= Date.now()) {
    try {
      const response = await fetch(
        `https://ipwho.is/${encodeURIComponent(ipAddress)}`,
        {
          signal: AbortSignal.timeout(2000),
          headers: { Accept: "application/json" }
        }
      );
      if (!response.ok) {
        return;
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
        return;
      }

      const location = formatLocationParts([
        data.city ?? "",
        data.region ?? "",
        data.country ?? ""
      ]);
      const countryCode = (data.country_code ?? "").trim().toUpperCase().slice(0, 4);
      const timezone = (data.timezone?.id ?? "").trim().slice(0, 80);

      if (!location && !countryCode && !timezone) {
        return;
      }

      if (cache.size > 2000) {
        cache.clear();
      }
      geo = {
        location,
        countryCode,
        timezone,
        expiresAt: Date.now() + GEO_CACHE_TTL_MS
      };
      cache.set(ipAddress, geo);
    } catch {
      return;
    }
  }

  if (!geo.location && !geo.countryCode && !geo.timezone) {
    return;
  }

  await queryDatabase(
    `UPDATE visitor_identities
     SET location = COALESCE(NULLIF($2, ''), location),
         country_code = COALESCE(NULLIF($3, ''), country_code),
         timezone = COALESCE(NULLIF(timezone, ''), $4)
     WHERE visitor_key = $1`,
    [visitorKey, geo.location, geo.countryCode, geo.timezone]
  );
}

export async function recordPreparedVisit(
  context: PreparedVisitContext,
  options?: { heartbeat?: boolean; eventType?: AnalyticsEventType }
) {
  const isHeartbeat = Boolean(options?.heartbeat);
  const result = await queryDatabase<{ id: string }>(
    `INSERT INTO visitor_identities (
       visitor_key, ip_hash, ip_address, location, country_code,
       browser, os, device_type, user_agent, timezone, utc_offset,
       language, screen_size, referrer, last_path,
       user_agent_hash, session_id,
       first_seen_at, last_seen_at, last_unique_at, unique_visit_count
     )
     VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10, $11,
       $12, $13, $14, $15,
       $16, $17,
       NOW(), NOW(), NOW(), 1
     )
     ON CONFLICT (visitor_key)
     DO UPDATE SET
       last_seen_at = NOW(),
       ip_hash = EXCLUDED.ip_hash,
       ip_address = CASE
         WHEN EXCLUDED.ip_address NOT IN ('', 'unknown')
         THEN EXCLUDED.ip_address
         ELSE visitor_identities.ip_address
       END,
       location = CASE
         WHEN EXCLUDED.location <> ''
         THEN EXCLUDED.location
         ELSE visitor_identities.location
       END,
       country_code = CASE
         WHEN EXCLUDED.country_code <> ''
         THEN EXCLUDED.country_code
         ELSE visitor_identities.country_code
       END,
       browser = CASE
         WHEN EXCLUDED.browser NOT IN ('', 'Unknown', 'Unknown Browser')
         THEN EXCLUDED.browser
         ELSE visitor_identities.browser
       END,
       os = CASE
         WHEN EXCLUDED.os NOT IN ('', 'Unknown', 'Unknown OS')
         THEN EXCLUDED.os
         ELSE visitor_identities.os
       END,
       device_type = COALESCE(NULLIF(EXCLUDED.device_type, ''), visitor_identities.device_type),
       user_agent = COALESCE(NULLIF(EXCLUDED.user_agent, ''), visitor_identities.user_agent),
       timezone = COALESCE(NULLIF(EXCLUDED.timezone, ''), visitor_identities.timezone),
       utc_offset = COALESCE(NULLIF(EXCLUDED.utc_offset, ''), visitor_identities.utc_offset),
       language = COALESCE(NULLIF(EXCLUDED.language, ''), visitor_identities.language),
       screen_size = COALESCE(NULLIF(EXCLUDED.screen_size, ''), visitor_identities.screen_size),
       referrer = COALESCE(NULLIF(EXCLUDED.referrer, ''), visitor_identities.referrer),
       last_path = CASE WHEN $19::boolean THEN visitor_identities.last_path ELSE EXCLUDED.last_path END,
       last_unique_at = CASE
         WHEN visitor_identities.last_unique_at < NOW() - ($18::interval)
         THEN NOW()
         ELSE visitor_identities.last_unique_at
       END,
       unique_visit_count = CASE
         WHEN visitor_identities.last_unique_at < NOW() - ($18::interval)
         THEN visitor_identities.unique_visit_count + 1
         ELSE visitor_identities.unique_visit_count
       END
     RETURNING id`,
    [
      context.visitorKey,
      context.ipHash,
      context.ipAddress,
      context.location,
      context.countryCode,
      context.browser,
      context.os,
      context.deviceType,
      context.userAgent,
      context.timezone,
      context.utcOffset,
      context.language,
      context.screenSize,
      context.referrer,
      context.path,
      context.userAgentHash,
      context.sessionId,
      `${SESSION_UNIQUE_WINDOW_MINUTES} minutes`,
      isHeartbeat
    ]
  );

  if (isHeartbeat) {
    return;
  }

  const visitorId = result.rows[0]?.id;
  if (!visitorId) {
    return;
  }

  const eventType = options?.eventType ?? "view";
  const dedupeSeconds = eventType === "view" ? PAGE_VIEW_DEDUPE_SECONDS : 3;

  await queryDatabase<{ id: string }>(
    `INSERT INTO visitor_page_visits (visitor_id, path, event_type)
     SELECT $1, $2, $3
     WHERE NOT EXISTS (
       SELECT 1
       FROM visitor_page_visits
       WHERE visitor_id = $1
         AND path = $2
         AND event_type = $3
         AND created_at > NOW() - ($4::interval)
     )
     RETURNING id`,
    [visitorId, context.path, eventType, `${dedupeSeconds} seconds`]
  );
}

export async function trackPublicVisit(
  path: string,
  options?: { eventType?: AnalyticsEventType }
) {
  const context = await prepareVisitorContext(path);
  if (context.isNewSession) {
    const cookieStore = await cookies();
    cookieStore.set(VISITOR_SESSION_COOKIE, context.sessionId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: VISITOR_SESSION_MAX_AGE
    });
  }

  await recordPreparedVisit(context, { eventType: options?.eventType });
}

export async function getAnalyticsSummary(): Promise<AnalyticsSummary> {
  const result = await queryDatabase<{
    total_visitors: string;
    today_visitors: string;
    active_visitors: string;
    unique_content_views: string;
    page_views: string;
    total_downloads: string;
    total_copies: string;
  }>(
    `WITH bounds AS (
       SELECT
         date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AS today_start,
         NOW() - ($1::interval) AS active_since
     ),
     identity_stats AS (
       SELECT
         COUNT(DISTINCT session_id) AS total_visitors,
         COUNT(DISTINCT session_id) FILTER (WHERE last_seen_at >= b.today_start) AS today_visitors,
         COUNT(DISTINCT session_id) FILTER (WHERE last_seen_at >= b.active_since) AS active_visitors
       FROM visitor_identities
       CROSS JOIN bounds b
     ),
     visit_stats AS (
       SELECT
         COUNT(*) FILTER (WHERE v.event_type = 'view') AS page_views,
         COUNT(*) FILTER (WHERE v.event_type = 'download' OR v.path LIKE '%?download=1') AS visit_downloads,
         COUNT(*) FILTER (WHERE v.event_type = 'copy') AS visit_copies,
         COUNT(DISTINCT (
           vi.session_id || ':' ||
           CASE
             WHEN v.path LIKE '/api/files/%' THEN 'file:' || split_part(regexp_replace(v.path, '\\?.*$', ''), '/', 4)
             WHEN v.path LIKE '/files/%' THEN 'file:' || split_part(regexp_replace(v.path, '\\?.*$', ''), '/', 3)
             WHEN v.path LIKE '/api/pdfs/%' THEN 'pdf:' || split_part(regexp_replace(v.path, '\\?.*$', ''), '/', 4)
             WHEN v.path LIKE '/texts/%' THEN 'text:' || split_part(v.path, '/', 3)
             ELSE NULL
           END
         )) FILTER (
           WHERE v.event_type = 'view'
             AND (
               v.path LIKE '/api/files/%'
               OR v.path LIKE '/files/%'
               OR v.path LIKE '/api/pdfs/%'
               OR v.path LIKE '/texts/%'
             )
         ) AS unique_content_views
       FROM visitor_page_visits v
       JOIN visitor_identities vi ON vi.id = v.visitor_id
     ),
     file_totals AS (
       SELECT COALESCE(SUM(download_count), 0) AS stored_downloads FROM stored_files
     ),
     text_totals AS (
       SELECT COALESCE(SUM(copy_count), 0) AS stored_copies FROM text_entries
     )
     SELECT
       i.total_visitors,
       i.today_visitors,
       i.active_visitors,
       v.unique_content_views,
       v.page_views,
       GREATEST(v.visit_downloads, f.stored_downloads) AS total_downloads,
       GREATEST(v.visit_copies, t.stored_copies) AS total_copies
     FROM identity_stats i
     CROSS JOIN visit_stats v
     CROSS JOIN file_totals f
     CROSS JOIN text_totals t`,
    [`${ACTIVE_VISITOR_WINDOW_SECONDS} seconds`]
  );

  const row = result.rows[0];

  return {
    totalVisitors: Number(row?.total_visitors ?? 0),
    todayVisitors: Number(row?.today_visitors ?? 0),
    activeVisitors: Number(row?.active_visitors ?? 0),
    uniqueContentViews: Number(row?.unique_content_views ?? 0),
    pageViews: Number(row?.page_views ?? 0),
    totalDownloads: Number(row?.total_downloads ?? 0),
    totalCopies: Number(row?.total_copies ?? 0)
  };
}

function emptyContentAnalytics(): ContentAnalytics {
  return {
    totalViews: 0,
    uniqueViews: 0,
    downloads: 0,
    copies: 0,
    lastViewed: null
  };
}

function mapContentRow(row?: {
  total_views: string;
  unique_views: string;
  downloads?: string;
  copies?: string;
  last_viewed: Date | null;
}): ContentAnalytics {
  if (!row) {
    return emptyContentAnalytics();
  }

  return {
    totalViews: Number(row.total_views ?? 0),
    uniqueViews: Number(row.unique_views ?? 0),
    downloads: Number(row.downloads ?? 0),
    copies: Number(row.copies ?? 0),
    lastViewed: row.last_viewed ? row.last_viewed.toISOString() : null
  };
}

export function getFileAnalyticsPaths(id: string) {
  return [`/api/files/${id}`, `/api/files/${id}?download=1`, `/files/${id}`];
}

export function getPdfAnalyticsPaths(id: string) {
  return [`/api/pdfs/${id}`, `/api/pdfs/${id}?download=1`];
}

export function getTextAnalyticsPaths(id: string) {
  return [`/texts/${id}`];
}

export async function getContentAnalytics(paths: string[]): Promise<ContentAnalytics> {
  if (paths.length === 0) {
    return emptyContentAnalytics();
  }

  const result = await queryDatabase<{
    total_views: string;
    unique_views: string;
    downloads: string;
    copies: string;
    last_viewed: Date | null;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE v.event_type = 'view') AS total_views,
       COUNT(DISTINCT vi.session_id) FILTER (WHERE v.event_type = 'view') AS unique_views,
       COUNT(*) FILTER (WHERE v.event_type = 'download' OR v.path LIKE '%?download=1') AS downloads,
       COUNT(*) FILTER (WHERE v.event_type = 'copy') AS copies,
       MAX(v.created_at) AS last_viewed
     FROM visitor_page_visits v
     JOIN visitor_identities vi ON vi.id = v.visitor_id
     WHERE v.path = ANY($1::text[])`,
    [paths]
  );

  return mapContentRow(result.rows[0]);
}

export async function getAllContentAnalyticsMaps(): Promise<{
  files: Record<string, ContentAnalytics>;
  texts: Record<string, ContentAnalytics>;
}> {
  const result = await queryDatabase<{
    kind: "file" | "text";
    content_id: string;
    total_views: string;
    unique_views: string;
    downloads: string;
    copies: string;
    last_viewed: Date | null;
  }>(
    `SELECT
       CASE WHEN v.path LIKE '/texts/%' THEN 'text' ELSE 'file' END AS kind,
       CASE
         WHEN v.path LIKE '/api/files/%' THEN split_part(regexp_replace(v.path, '\\?.*$', ''), '/', 4)
         WHEN v.path LIKE '/files/%' THEN split_part(regexp_replace(v.path, '\\?.*$', ''), '/', 3)
         WHEN v.path LIKE '/texts/%' THEN split_part(v.path, '/', 3)
       END AS content_id,
       COUNT(*) FILTER (WHERE v.event_type = 'view') AS total_views,
       COUNT(DISTINCT vi.session_id) FILTER (WHERE v.event_type = 'view') AS unique_views,
       COUNT(*) FILTER (WHERE v.event_type = 'download' OR v.path LIKE '%?download=1') AS downloads,
       COUNT(*) FILTER (WHERE v.event_type = 'copy') AS copies,
       MAX(v.created_at) AS last_viewed
     FROM visitor_page_visits v
     JOIN visitor_identities vi ON vi.id = v.visitor_id
     WHERE v.path LIKE '/api/files/%' OR v.path LIKE '/files/%' OR v.path LIKE '/texts/%'
     GROUP BY kind, content_id`
  );

  const files: Record<string, ContentAnalytics> = {};
  const texts: Record<string, ContentAnalytics> = {};

  for (const row of result.rows) {
    if (!row.content_id) continue;
    const mapped = mapContentRow(row);
    if (row.kind === "text") {
      texts[row.content_id] = mapped;
    } else {
      files[row.content_id] = mapped;
    }
  }

  return { files, texts };
}

export async function getFileAnalyticsMap() {
  const { files } = await getAllContentAnalyticsMaps();
  return files;
}

export async function getTextAnalyticsMap() {
  const { texts } = await getAllContentAnalyticsMaps();
  return texts;
}

export async function getTopViewedFiles(limit = 5): Promise<TopContentAnalytics[]> {
  const result = await queryDatabase<{
    id: string;
    title: string;
    total_views: string;
    unique_views: string;
    downloads: string;
    copies: string;
    last_viewed: Date | null;
  }>(
    `WITH file_stats AS (
       SELECT
         CASE
           WHEN v.path LIKE '/api/files/%' THEN split_part(regexp_replace(v.path, '\\?.*$', ''), '/', 4)
           WHEN v.path LIKE '/files/%' THEN split_part(regexp_replace(v.path, '\\?.*$', ''), '/', 3)
         END AS content_id,
         COUNT(*) FILTER (WHERE v.event_type = 'view') AS total_views,
         COUNT(DISTINCT vi.session_id) FILTER (WHERE v.event_type = 'view') AS unique_views,
         COUNT(*) FILTER (WHERE v.event_type = 'download' OR v.path LIKE '%?download=1') AS downloads,
         COUNT(*) FILTER (WHERE v.event_type = 'copy') AS copies,
         MAX(v.created_at) AS last_viewed
       FROM visitor_page_visits v
       JOIN visitor_identities vi ON vi.id = v.visitor_id
       WHERE v.path LIKE '/api/files/%' OR v.path LIKE '/files/%'
       GROUP BY content_id
     )
     SELECT
       f.id,
       f.title,
       COALESCE(s.total_views, 0) AS total_views,
       COALESCE(s.unique_views, 0) AS unique_views,
       GREATEST(COALESCE(s.downloads, 0), f.download_count) AS downloads,
       COALESCE(s.copies, 0) AS copies,
       s.last_viewed
     FROM stored_files f
     LEFT JOIN file_stats s ON s.content_id = f.id::text
     ORDER BY COALESCE(s.total_views, 0) DESC, GREATEST(COALESCE(s.downloads, 0), f.download_count) DESC, f.created_at DESC
     LIMIT $1`,
    [limit]
  );
  return result.rows.map((r) => ({ id: r.id, title: r.title, ...mapContentRow(r) }));
}

export async function getTopViewedTexts(limit = 5): Promise<TopContentAnalytics[]> {
  const result = await queryDatabase<{
    id: string;
    title: string;
    total_views: string;
    unique_views: string;
    downloads: string;
    copies: string;
    last_viewed: Date | null;
  }>(
    `WITH text_stats AS (
       SELECT
         split_part(v.path, '/', 3) AS content_id,
         COUNT(*) FILTER (WHERE v.event_type = 'view') AS total_views,
         COUNT(DISTINCT vi.session_id) FILTER (WHERE v.event_type = 'view') AS unique_views,
         0::bigint AS downloads,
         COUNT(*) FILTER (WHERE v.event_type = 'copy') AS copies,
         MAX(v.created_at) AS last_viewed
       FROM visitor_page_visits v
       JOIN visitor_identities vi ON vi.id = v.visitor_id
       WHERE v.path LIKE '/texts/%'
       GROUP BY content_id
     )
     SELECT
       t.id,
       t.title,
       COALESCE(s.total_views, 0) AS total_views,
       COALESCE(s.unique_views, 0) AS unique_views,
       0::bigint AS downloads,
       GREATEST(COALESCE(s.copies, 0), t.copy_count) AS copies,
       s.last_viewed
     FROM text_entries t
     LEFT JOIN text_stats s ON s.content_id = t.id::text
     ORDER BY COALESCE(s.total_views, 0) DESC, GREATEST(COALESCE(s.copies, 0), t.copy_count) DESC, t.created_at DESC
     LIMIT $1`,
    [limit]
  );
  return result.rows.map((r) => ({ id: r.id, title: r.title, ...mapContentRow(r) }));
}

export async function getRecentVisitors(limit = 25): Promise<RecentVisitorItem[]> {
  const result = await queryDatabase<{
    id: string;
    session_id: string;
    ip_address: string;
    location: string;
    country_code: string;
    browser: string;
    os: string;
    device_type: string;
    timezone: string;
    utc_offset: string;
    language: string;
    screen_size: string;
    referrer: string;
    last_path: string;
    first_seen_at: Date;
    last_seen_at: Date;
    unique_visit_count: number;
    is_active: boolean;
    page_count: string;
    download_count: string;
    copy_count: string;
    event_count: string;
  }>(
    `SELECT
       vi.id,
       vi.session_id,
       vi.ip_address,
       vi.location,
       vi.country_code,
       vi.browser,
       vi.os,
       vi.device_type,
       vi.timezone,
       vi.utc_offset,
       vi.language,
       vi.screen_size,
       vi.referrer,
       vi.last_path,
       vi.first_seen_at,
       vi.last_seen_at,
       vi.unique_visit_count,
       (vi.last_seen_at >= NOW() - ($2::interval)) AS is_active,
       COUNT(v.id) FILTER (WHERE v.event_type = 'view') AS page_count,
       COUNT(v.id) FILTER (WHERE v.event_type = 'download' OR v.path LIKE '%?download=1') AS download_count,
       COUNT(v.id) FILTER (WHERE v.event_type = 'copy') AS copy_count,
       COUNT(v.id) AS event_count
     FROM visitor_identities vi
     LEFT JOIN visitor_page_visits v ON v.visitor_id = vi.id
     GROUP BY
       vi.id, vi.session_id, vi.ip_address, vi.location, vi.country_code,
       vi.browser, vi.os, vi.device_type, vi.timezone, vi.utc_offset,
       vi.language, vi.screen_size, vi.referrer, vi.last_path,
       vi.first_seen_at, vi.last_seen_at, vi.unique_visit_count
     ORDER BY vi.last_seen_at DESC
     LIMIT $1`,
    [limit, `${ACTIVE_VISITOR_WINDOW_SECONDS} seconds`]
  );

  return result.rows.map((row) => ({
    id: row.id,
    sessionLabel: `Visitor #${row.session_id.slice(0, 6).toUpperCase()}`,
    ipAddress: row.ip_address || "Unknown",
    location: row.location || "",
    countryCode: row.country_code || "",
    browser: row.browser || "Unknown",
    os: row.os || "Unknown",
    deviceType: row.device_type || "Desktop",
    timezone: row.timezone || "",
    utcOffset: row.utc_offset || "",
    language: row.language || "",
    screenSize: row.screen_size || "",
    referrer: row.referrer || "",
    lastPath: row.last_path || "/",
    firstSeenAt: row.first_seen_at.toISOString(),
    lastSeenAt: row.last_seen_at.toISOString(),
    uniqueVisitCount: row.unique_visit_count,
    returnVisitCount: Math.max(0, row.unique_visit_count - 1),
    isActive: Boolean(row.is_active),
    pageCount: Number(row.page_count ?? 0),
    downloadCount: Number(row.download_count ?? 0),
    copyCount: Number(row.copy_count ?? 0),
    eventCount: Number(row.event_count ?? 0)
  }));
}

export async function deleteVisitorSession(id: string): Promise<boolean> {
  const result = await queryDatabase<{ id: string }>(
    `DELETE FROM visitor_identities
     WHERE id = $1
     RETURNING id`,
    [id]
  );
  if ((result.rowCount ?? 0) > 0) {
    try {
      revalidateTag("analytics", { expire: 0 });
    } catch {
      // Ignore cache revalidation failures outside request context
    }
    return true;
  }
  return false;
}

export async function clearVisitorHistory(): Promise<number> {
  const result = await queryDatabase<{ id: string }>(
    `DELETE FROM visitor_identities
     RETURNING id`
  );
  try {
    revalidateTag("analytics", { expire: 0 });
  } catch {
    // Ignore cache revalidation failures outside request context
  }
  return result.rowCount ?? 0;
}

export async function getAnalyticsTimeSeries(input: {
  range: AnalyticsRange;
  from?: string;
  to?: string;
}): Promise<{
  points: TimeSeriesPoint[];
  totals: { visitors: number; views: number; downloads: number; copies: number };
}> {
  const now = new Date();
  let startDate: Date;
  let endDate: Date = now;
  let hourly = false;

  if (input.range === "today") {
    hourly = true;
    startDate = new Date(now.getTime() - 23 * 60 * 60 * 1000);
    startDate.setMinutes(0, 0, 0);
  } else if (input.range === "7d") {
    startDate = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
  } else if (input.range === "90d") {
    startDate = new Date(now.getTime() - 89 * 24 * 60 * 60 * 1000);
  } else if (input.range === "custom" && input.from && input.to) {
    const parsedFrom = new Date(input.from);
    const parsedTo = new Date(input.to);
    if (!Number.isNaN(parsedFrom.getTime()) && !Number.isNaN(parsedTo.getTime())) {
      startDate = parsedFrom;
      endDate = new Date(parsedTo.getTime() + 24 * 60 * 60 * 1000 - 1);
      if (endDate.getTime() - startDate.getTime() <= 48 * 60 * 60 * 1000) {
        hourly = true;
      }
    } else {
      startDate = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
    }
  } else {
    startDate = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  }

  const bucketUnit = hourly ? "hour" : "day";
  const stepInterval = hourly ? "1 hour" : "1 day";

  const result = await queryDatabase<{
    bucket: Date;
    visitors: string;
    views: string;
    downloads: string;
    copies: string;
  }>(
    `WITH series AS (
       SELECT generate_series(
         date_trunc($1, $2::timestamptz AT TIME ZONE 'Asia/Kolkata'),
         date_trunc($1, $3::timestamptz AT TIME ZONE 'Asia/Kolkata'),
         $4::interval
       ) AS bucket_local
     ),
     events AS (
       SELECT
         date_trunc($1, v.created_at AT TIME ZONE 'Asia/Kolkata') AS bucket_local,
         vi.session_id,
         v.event_type,
         v.path
       FROM visitor_page_visits v
       JOIN visitor_identities vi ON vi.id = v.visitor_id
       WHERE v.created_at >= $2::timestamptz
         AND v.created_at <= $3::timestamptz
     )
     SELECT
       (s.bucket_local AT TIME ZONE 'Asia/Kolkata') AS bucket,
       COUNT(DISTINCT e.session_id) AS visitors,
       COUNT(e.session_id) FILTER (WHERE e.event_type = 'view') AS views,
       COUNT(e.session_id) FILTER (WHERE e.event_type = 'download' OR e.path LIKE '%?download=1') AS downloads,
       COUNT(e.session_id) FILTER (WHERE e.event_type = 'copy') AS copies
     FROM series s
     LEFT JOIN events e ON e.bucket_local = s.bucket_local
     GROUP BY s.bucket_local
     ORDER BY s.bucket_local ASC`,
    [bucketUnit, startDate.toISOString(), endDate.toISOString(), stepInterval]
  );

  const labelFormatter = new Intl.DateTimeFormat(
    "en-IN",
    hourly
      ? { hour: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }
      : { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" }
  );

  const points: TimeSeriesPoint[] = result.rows.map((row) => ({
    date: row.bucket.toISOString(),
    label: labelFormatter.format(row.bucket),
    visitors: Number(row.visitors ?? 0),
    views: Number(row.views ?? 0),
    downloads: Number(row.downloads ?? 0),
    copies: Number(row.copies ?? 0)
  }));

  const totalsResult = await queryDatabase<{
    visitors: string;
    views: string;
    downloads: string;
    copies: string;
  }>(
    `SELECT
       COUNT(DISTINCT vi.session_id) AS visitors,
       COUNT(*) FILTER (WHERE v.event_type = 'view') AS views,
       COUNT(*) FILTER (WHERE v.event_type = 'download' OR v.path LIKE '%?download=1') AS downloads,
       COUNT(*) FILTER (WHERE v.event_type = 'copy') AS copies
     FROM visitor_page_visits v
     JOIN visitor_identities vi ON vi.id = v.visitor_id
     WHERE v.created_at >= $1::timestamptz
       AND v.created_at <= $2::timestamptz`,
    [startDate.toISOString(), endDate.toISOString()]
  );

  const totalsRow = totalsResult.rows[0];
  return {
    points,
    totals: {
      visitors: Number(totalsRow?.visitors ?? 0),
      views: Number(totalsRow?.views ?? 0),
      downloads: Number(totalsRow?.downloads ?? 0),
      copies: Number(totalsRow?.copies ?? 0)
    }
  };
}

export const getCachedAnalyticsSummary = unstable_cache(
  async () => getAnalyticsSummary(),
  ["dumpyard-analytics-summary"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedAllContentAnalyticsMaps = unstable_cache(
  async () => getAllContentAnalyticsMaps(),
  ["dumpyard-all-analytics-maps"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedFileAnalyticsMap = unstable_cache(
  async () => getFileAnalyticsMap(),
  ["dumpyard-file-analytics-map"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedTextAnalyticsMap = unstable_cache(
  async () => getTextAnalyticsMap(),
  ["dumpyard-text-analytics-map"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedTopViewedFiles = unstable_cache(
  async () => getTopViewedFiles(5),
  ["dumpyard-top-files"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedTopViewedTexts = unstable_cache(
  async () => getTopViewedTexts(5),
  ["dumpyard-top-texts"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedFileAnalytics = unstable_cache(
  async (id: string) => getContentAnalytics(getFileAnalyticsPaths(id)),
  ["dumpyard-file-analytics-item"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedTextAnalytics = unstable_cache(
  async (id: string) => getContentAnalytics(getTextAnalyticsPaths(id)),
  ["dumpyard-text-analytics-item"],
  { revalidate: 30, tags: ["analytics"] }
);

export const getCachedPdfAnalytics = unstable_cache(
  async (id: string) => getContentAnalytics(getPdfAnalyticsPaths(id)),
  ["dumpyard-pdf-analytics-item"],
  { revalidate: 30, tags: ["analytics"] }
);
