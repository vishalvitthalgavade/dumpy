import { createHash, randomUUID } from "crypto";
import { unstable_cache } from "next/cache";
import { cookies, headers } from "next/headers";
import { queryDatabase } from "@/lib/db";

export const VISITOR_SESSION_COOKIE = "dumpyard_visitor";
export const VISITOR_SESSION_MAX_AGE = 60 * 60 * 24 * 365;
const UNIQUE_WINDOW_MINUTES = 30;

export type AnalyticsSummary = {
  totalVisitors: number;
  todayVisitors: number;
  activeVisitors: number;
  uniqueContentViews: number;
  pageViews: number;
};

export type ContentAnalytics = {
  totalViews: number;
  uniqueViews: number;
  lastViewed: string | null;
};

export type TopContentAnalytics = ContentAnalytics & {
  id: string;
  title: string;
};

export type PreparedVisitContext = {
  path: string;
  visitorKey: string;
  ipHash: string;
  userAgentHash: string;
  sessionId: string;
  isNewSession: boolean;
};

function hashValue(value: string) {
  const salt = process.env.AUTH_SECRET ?? "dumpyard-analytics";
  return createHash("sha256").update(`${salt}:${value}`).digest("hex");
}

function getIpAddress(headerStore: Headers) {
  const forwardedFor = headerStore.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0]?.trim() || "unknown";
  }

  return (
    headerStore.get("x-real-ip") ??
    headerStore.get("cf-connecting-ip") ??
    "unknown"
  );
}

export async function prepareVisitorContext(path: string): Promise<PreparedVisitContext> {
  const headerStore = await headers();
  const cookieStore = await cookies();
  const existingSession = cookieStore.get(VISITOR_SESSION_COOKIE)?.value;
  const isNewSession = !existingSession;
  const sessionId = existingSession || randomUUID();

  const userAgent = headerStore.get("user-agent") ?? "unknown";
  const ipAddress = getIpAddress(headerStore);
  const ipHash = hashValue(ipAddress);
  const userAgentHash = hashValue(userAgent);
  const visitorKey = hashValue(`${ipHash}:${userAgentHash}:${sessionId}`);

  return {
    path,
    visitorKey,
    ipHash,
    userAgentHash,
    sessionId,
    isNewSession
  };
}

export async function recordPreparedVisit(context: PreparedVisitContext) {
  const result = await queryDatabase<{ id: string }>(
    `INSERT INTO visitor_identities (
       visitor_key, ip_hash, user_agent_hash, session_id,
       first_seen_at, last_seen_at, last_unique_at, unique_visit_count
     )
     VALUES ($1, $2, $3, $4, NOW(), NOW(), NOW(), 1)
     ON CONFLICT (visitor_key)
     DO UPDATE SET
       last_seen_at = NOW(),
       last_unique_at = CASE
         WHEN visitor_identities.last_unique_at < NOW() - ($5::interval)
         THEN NOW()
         ELSE visitor_identities.last_unique_at
       END,
       unique_visit_count = CASE
         WHEN visitor_identities.last_unique_at < NOW() - ($5::interval)
         THEN visitor_identities.unique_visit_count + 1
         ELSE visitor_identities.unique_visit_count
       END
     RETURNING id`,
    [
      context.visitorKey,
      context.ipHash,
      context.userAgentHash,
      context.sessionId,
      `${UNIQUE_WINDOW_MINUTES} minutes`
    ]
  );

  const visitorId = result.rows[0]?.id;
  if (!visitorId) {
    return;
  }

  await queryDatabase<{ id: string }>(
    `INSERT INTO visitor_page_visits (visitor_id, path)
     SELECT $1, $2
     WHERE NOT EXISTS (
       SELECT 1
       FROM visitor_page_visits
       WHERE visitor_id = $1
         AND path = $2
         AND created_at > NOW() - ($3::interval)
     )
     RETURNING id`,
    [visitorId, context.path, `${UNIQUE_WINDOW_MINUTES} minutes`]
  );
}

export async function trackPublicVisit(path: string) {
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

  await recordPreparedVisit(context);
}

export async function getAnalyticsSummary(): Promise<AnalyticsSummary> {
  const result = await queryDatabase<{
    total_visitors: string;
    today_visitors: string;
    active_visitors: string;
    unique_content_views: string;
    page_views: string;
  }>(
    `WITH bounds AS (
       SELECT
         date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AS today_start,
         NOW() - INTERVAL '5 minutes' AS active_since
     )
     SELECT
       COUNT(DISTINCT v.visitor_id) AS total_visitors,
       COUNT(DISTINCT v.visitor_id) FILTER (WHERE v.created_at >= b.today_start) AS today_visitors,
       COUNT(DISTINCT v.visitor_id) FILTER (WHERE v.created_at >= b.active_since) AS active_visitors,
       COUNT(DISTINCT (v.visitor_id::text || ':' || v.path)) AS unique_content_views,
       COUNT(*) AS page_views
     FROM visitor_page_visits v
     CROSS JOIN bounds b`
  );

  const row = result.rows[0];

  return {
    totalVisitors: Number(row?.total_visitors ?? 0),
    todayVisitors: Number(row?.today_visitors ?? 0),
    activeVisitors: Number(row?.active_visitors ?? 0),
    uniqueContentViews: Number(row?.unique_content_views ?? 0),
    pageViews: Number(row?.page_views ?? 0)
  };
}

function emptyContentAnalytics(): ContentAnalytics {
  return {
    totalViews: 0,
    uniqueViews: 0,
    lastViewed: null
  };
}

function mapContentRow(row?: {
  total_views: string;
  unique_views: string;
  last_viewed: Date | null;
}): ContentAnalytics {
  if (!row) {
    return emptyContentAnalytics();
  }

  return {
    totalViews: Number(row.total_views ?? 0),
    uniqueViews: Number(row.unique_views ?? 0),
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
    last_viewed: Date | null;
  }>(
    `SELECT
       COUNT(*) AS total_views,
       COUNT(DISTINCT visitor_id) AS unique_views,
       MAX(created_at) AS last_viewed
     FROM visitor_page_visits
     WHERE path = ANY($1::text[])`,
    [paths]
  );

  return mapContentRow(result.rows[0]);
}

export async function getFileAnalyticsMap() {
  const result = await queryDatabase<{ content_id: string; total_views: string; unique_views: string; last_viewed: Date | null }>(
    `SELECT
       CASE
         WHEN path LIKE '/api/files/%' THEN split_part(regexp_replace(path, '\\?.*$', ''), '/', 4)
         WHEN path LIKE '/files/%' THEN split_part(regexp_replace(path, '\\?.*$', ''), '/', 3)
       END AS content_id,
       COUNT(*) AS total_views,
       COUNT(DISTINCT visitor_id) AS unique_views,
       MAX(created_at) AS last_viewed
     FROM visitor_page_visits
     WHERE path LIKE '/api/files/%' OR path LIKE '/files/%'
     GROUP BY content_id`
  );
  return Object.fromEntries(result.rows.filter(r => r.content_id).map(r => [r.content_id, mapContentRow(r)]));
}

export async function getTextAnalyticsMap() {
  const result = await queryDatabase<{ content_id: string; total_views: string; unique_views: string; last_viewed: Date | null }>(
    `SELECT split_part(path, '/', 3) AS content_id, COUNT(*) AS total_views, COUNT(DISTINCT visitor_id) AS unique_views, MAX(created_at) AS last_viewed
     FROM visitor_page_visits WHERE path LIKE '/texts/%' GROUP BY content_id`
  );
  return Object.fromEntries(result.rows.filter(r => r.content_id).map(r => [r.content_id, mapContentRow(r)]));
}

export async function getTopViewedFiles(limit = 5): Promise<TopContentAnalytics[]> {
  const result = await queryDatabase<{ id: string; title: string; total_views: string; unique_views: string; last_viewed: Date | null }>(
    `WITH file_stats AS (
       SELECT
         CASE
           WHEN path LIKE '/api/files/%' THEN split_part(regexp_replace(path, '\\?.*$', ''), '/', 4)
           WHEN path LIKE '/files/%' THEN split_part(regexp_replace(path, '\\?.*$', ''), '/', 3)
         END AS content_id,
         COUNT(*) AS total_views,
         COUNT(DISTINCT visitor_id) AS unique_views,
         MAX(created_at) AS last_viewed
       FROM visitor_page_visits
       WHERE path LIKE '/api/files/%' OR path LIKE '/files/%'
       GROUP BY content_id
     )
     SELECT f.id, f.title, COALESCE(s.total_views, 0) AS total_views, COALESCE(s.unique_views, 0) AS unique_views, s.last_viewed
     FROM stored_files f
     LEFT JOIN file_stats s ON s.content_id = f.id::text
     ORDER BY COALESCE(s.total_views, 0) DESC, COALESCE(s.unique_views, 0) DESC, f.created_at DESC
     LIMIT $1`,
    [limit]
  );
  return result.rows.map(r => ({ id: r.id, title: r.title, ...mapContentRow(r) }));
}

export async function getTopViewedTexts(limit = 5): Promise<TopContentAnalytics[]> {
  const result = await queryDatabase<{ id: string; title: string; total_views: string; unique_views: string; last_viewed: Date | null }>(
    `WITH text_stats AS (
       SELECT
         split_part(path, '/', 3) AS content_id,
         COUNT(*) AS total_views,
         COUNT(DISTINCT visitor_id) AS unique_views,
         MAX(created_at) AS last_viewed
       FROM visitor_page_visits
       WHERE path LIKE '/texts/%'
       GROUP BY content_id
     )
     SELECT t.id, t.title, COALESCE(s.total_views, 0) AS total_views, COALESCE(s.unique_views, 0) AS unique_views, s.last_viewed
     FROM text_entries t
     LEFT JOIN text_stats s ON s.content_id = t.id::text
     ORDER BY COALESCE(s.total_views, 0) DESC, COALESCE(s.unique_views, 0) DESC, t.created_at DESC
     LIMIT $1`,
    [limit]
  );
  return result.rows.map(r => ({ id: r.id, title: r.title, ...mapContentRow(r) }));
}

export const getCachedAnalyticsSummary = unstable_cache(
  async () => getAnalyticsSummary(),
  ["dumpyard-analytics-summary"],
  { revalidate: 15, tags: ["analytics"] }
);

export const getCachedFileAnalyticsMap = unstable_cache(
  async () => getFileAnalyticsMap(),
  ["dumpyard-file-analytics-map"],
  { revalidate: 15, tags: ["analytics"] }
);

export const getCachedTextAnalyticsMap = unstable_cache(
  async () => getTextAnalyticsMap(),
  ["dumpyard-text-analytics-map"],
  { revalidate: 15, tags: ["analytics"] }
);

export const getCachedTopViewedFiles = unstable_cache(
  async () => getTopViewedFiles(5),
  ["dumpyard-top-files"],
  { revalidate: 15, tags: ["analytics"] }
);

export const getCachedTopViewedTexts = unstable_cache(
  async () => getTopViewedTexts(5),
  ["dumpyard-top-texts"],
  { revalidate: 15, tags: ["analytics"] }
);

export const getCachedFileAnalytics = unstable_cache(
  async (id: string) => getContentAnalytics(getFileAnalyticsPaths(id)),
  ["dumpyard-file-analytics-item"],
  { revalidate: 15, tags: ["analytics"] }
);

export const getCachedTextAnalytics = unstable_cache(
  async (id: string) => getContentAnalytics(getTextAnalyticsPaths(id)),
  ["dumpyard-text-analytics-item"],
  { revalidate: 15, tags: ["analytics"] }
);

export const getCachedPdfAnalytics = unstable_cache(
  async (id: string) => getContentAnalytics(getPdfAnalyticsPaths(id)),
  ["dumpyard-pdf-analytics-item"],
  { revalidate: 15, tags: ["analytics"] }
);
