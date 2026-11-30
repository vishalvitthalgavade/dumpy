import { unstable_cache } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { Pool } from "pg";
import {
  extractRequestTelemetry,
  isPrivateOrLocalIp,
  lookupIpGeoCached
} from "@/lib/request-telemetry";
import { slugifyCategory } from "@/lib/security";

declare global {
  var dumpyardPool: Pool | undefined;
  var dumpyardSchemaPromise: Promise<void> | undefined;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = "code" in error ? String(error.code) : "";
  const message = "message" in error ? String(error.message) : "";
  return (
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "57P01" ||
    code === "53300" ||
    message.includes("Connection terminated") ||
    message.includes("timeout expired")
  );
}

function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured.");
  }

  if (!global.dumpyardPool) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 30000,
      statement_timeout: 15000,
      keepAlive: true,
      max: 10,
      ssl: process.env.DATABASE_URL.includes("localhost")
        ? false
        : { rejectUnauthorized: false }
    });
    pool.on("error", (error) => {
      console.error("[db] idle client error", error);
    });
    global.dumpyardPool = pool;
  }

  return global.dumpyardPool;
}

async function runPoolQuery<Row extends object = Record<string, unknown>>(
  text: string,
  values: unknown[] = []
) {
  try {
    return await getPool().query<Row>(text, values);
  } catch (error) {
    if (isTransientDbError(error)) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return getPool().query<Row>(text, values);
    }
    throw error;
  }
}

async function runSchemaInitialization() {
  const check = await runPoolQuery<{ ready: boolean }>(`
    SELECT (
      to_regclass('public.stored_files') IS NOT NULL
      AND to_regclass('public.text_entries') IS NOT NULL
      AND to_regclass('public.visitor_page_visits') IS NOT NULL
      AND to_regclass('public.categories') IS NOT NULL
      AND to_regclass('public.admin_activity_logs') IS NOT NULL
      AND to_regclass('public.site_settings') IS NOT NULL
      AND to_regclass('public.visitor_page_visits_path_pattern_idx') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'stored_files'
          AND column_name = 'download_count'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'stored_files'
          AND column_name = 'sort_order'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'text_entries'
          AND column_name = 'copy_count'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'text_entries'
          AND column_name = 'sort_order'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'site_settings'
          AND column_name = 'regular_password_hash'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'visitor_page_visits'
          AND column_name = 'event_type'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'visitor_identities'
          AND column_name = 'last_path'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'admin_activity_logs'
          AND column_name = 'ip_address'
      )
    ) AS ready
  `);

  if (check.rows[0]?.ready) {
    return;
  }

  await runPoolQuery(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE IF NOT EXISTS pdfs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      size_bytes INTEGER NOT NULL,
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS stored_files (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      size_bytes INTEGER NOT NULL,
      data BYTEA,
      blob_url TEXT,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'General',
      tags TEXT[] NOT NULL DEFAULT '{}',
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS blob_url TEXT;
    ALTER TABLE stored_files ALTER COLUMN data DROP NOT NULL;
    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General';
    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS download_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    CREATE INDEX IF NOT EXISTS stored_files_created_at_idx
      ON stored_files (created_at);
    CREATE INDEX IF NOT EXISTS stored_files_sort_order_idx
      ON stored_files (sort_order ASC, created_at DESC);
    CREATE INDEX IF NOT EXISTS stored_files_category_idx
      ON stored_files (category);

    INSERT INTO stored_files (id, title, file_name, mime_type, size_bytes, data, created_at)
    SELECT id, title, file_name, mime_type, size_bytes, data, created_at
    FROM pdfs
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY DEFAULT 1,
      content TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT one_note CHECK (id = 1)
    );

    CREATE TABLE IF NOT EXISTS text_entries (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      tags TEXT[] NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'published',
      copy_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE text_entries ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
    ALTER TABLE text_entries ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General';
    ALTER TABLE text_entries ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE text_entries ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
    ALTER TABLE text_entries ADD COLUMN IF NOT EXISTS copy_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE text_entries ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

    CREATE INDEX IF NOT EXISTS text_entries_created_at_idx
      ON text_entries (created_at DESC);
    CREATE INDEX IF NOT EXISTS text_entries_sort_order_idx
      ON text_entries (sort_order ASC, created_at DESC);
    CREATE INDEX IF NOT EXISTS text_entries_status_idx
      ON text_entries (status);
    CREATE INDEX IF NOT EXISTS text_entries_category_idx
      ON text_entries (category);

    CREATE TABLE IF NOT EXISTS categories (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    INSERT INTO categories (name, slug, description)
    VALUES
      ('General', 'general', 'Shared resources and miscellaneous items'),
      ('Documents', 'documents', 'PDFs, guides, manuals, and study handouts'),
      ('Code & Snippets', 'code-snippets', 'Scripts, configurations, and technical notes'),
      ('Study Notes', 'study-notes', 'Summaries, revision sheets, and reference texts'),
      ('Media', 'media', 'Images, audio recordings, and video clips'),
      ('Archives', 'archives', 'Compressed packages and resource bundles')
    ON CONFLICT (name) DO NOTHING;

    CREATE TABLE IF NOT EXISTS admin_activity_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT 'system',
      target_id TEXT,
      summary TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'admin',
      ip_hash TEXT,
      ip_address TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      country_code TEXT NOT NULL DEFAULT '',
      browser TEXT NOT NULL DEFAULT '',
      os TEXT NOT NULL DEFAULT '',
      device_type TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS ip_address TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS location TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS country_code TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS browser TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS os TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS device_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_activity_logs ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT '';

    CREATE INDEX IF NOT EXISTS admin_activity_logs_created_at_idx
      ON admin_activity_logs (created_at DESC);

    CREATE TABLE IF NOT EXISTS site_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      site_title TEXT NOT NULL DEFAULT 'Dumpyard',
      site_tagline TEXT NOT NULL DEFAULT 'developed by a cheater for cheaters',
      hero_eyebrow TEXT NOT NULL DEFAULT 'Shared Digital Library',
      hero_heading TEXT NOT NULL DEFAULT 'Your resources, ready when you need them.',
      hero_description TEXT NOT NULL DEFAULT 'Browse thoughtfully organized files and formatted notes. Preview documents, search globally, and copy content in one click.',
      admin_display_name TEXT NOT NULL DEFAULT 'Admin',
      admin_email TEXT NOT NULL DEFAULT '',
      admin_password_hash TEXT,
      regular_password_hash TEXT,
      max_upload_mb INTEGER NOT NULL DEFAULT 10,
      allowed_extensions TEXT[] NOT NULL DEFAULT '{}',
      default_theme TEXT NOT NULL DEFAULT 'dark',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT one_site_settings CHECK (id = 1)
    );

    ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS regular_password_hash TEXT;

    INSERT INTO site_settings (id)
    VALUES (1)
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS visitor_identities (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      visitor_key TEXT NOT NULL UNIQUE,
      ip_hash TEXT NOT NULL,
      ip_address TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      country_code TEXT NOT NULL DEFAULT '',
      browser TEXT NOT NULL DEFAULT '',
      os TEXT NOT NULL DEFAULT '',
      device_type TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT '',
      utc_offset TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT '',
      screen_size TEXT NOT NULL DEFAULT '',
      referrer TEXT NOT NULL DEFAULT '',
      last_path TEXT NOT NULL DEFAULT '',
      user_agent_hash TEXT NOT NULL,
      session_id TEXT NOT NULL,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_unique_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      unique_visit_count INTEGER NOT NULL DEFAULT 1
    );

    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS ip_address TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS location TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS country_code TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS browser TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS os TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS device_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS utc_offset TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS screen_size TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS referrer TEXT NOT NULL DEFAULT '';
    ALTER TABLE visitor_identities ADD COLUMN IF NOT EXISTS last_path TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS visitor_page_visits (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      visitor_id UUID NOT NULL REFERENCES visitor_identities(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT 'view',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE visitor_page_visits ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'view';

    CREATE INDEX IF NOT EXISTS visitor_page_visits_created_at_idx
      ON visitor_page_visits (created_at);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_visitor_id_idx
      ON visitor_page_visits (visitor_id);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_path_idx
      ON visitor_page_visits (path);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_path_pattern_idx
      ON visitor_page_visits (path text_pattern_ops);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_event_type_idx
      ON visitor_page_visits (event_type, created_at);

    CREATE INDEX IF NOT EXISTS idx_visits_visitor_path
      ON visitor_page_visits (visitor_id, path);

    CREATE INDEX IF NOT EXISTS idx_visits_created_at
      ON visitor_page_visits (created_at);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_visitor_created_at_idx
      ON visitor_page_visits (visitor_id, created_at);

    INSERT INTO notes (id, content)
    VALUES (1, '')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO text_entries (title, content, created_at, updated_at)
    SELECT 'Saved Text', content, updated_at, updated_at
    FROM notes
    WHERE id = 1
      AND trim(content) <> ''
      AND NOT EXISTS (SELECT 1 FROM text_entries);
  `);
}

async function ensureSchema() {
  global.dumpyardSchemaPromise ??= runSchemaInitialization().catch((error) => {
    global.dumpyardSchemaPromise = undefined;
    throw error;
  });

  await global.dumpyardSchemaPromise;
}

export async function queryDatabase<Row extends object = Record<string, unknown>>(
  text: string,
  values: unknown[] = []
) {
  await ensureSchema();
  return runPoolQuery<Row>(text, values);
}

export type StoredFile = {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  description: string;
  category: string;
  tags: string[];
  downloadCount: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  blobUrl?: string | null;
};

export type PdfItem = {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export type NoteStatus = "draft" | "published";

export type TextEntry = {
  id: string;
  title: string;
  description: string;
  content: string;
  contentPreview: string;
  characterCount: number;
  category: string;
  tags: string[];
  status: NoteStatus;
  copyCount: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type CategoryItem = {
  id: string;
  name: string;
  slug: string;
  description: string;
  createdAt: string;
};

export type ActivityLogItem = {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  actor: string;
  ipAddress: string;
  location: string;
  countryCode: string;
  browser: string;
  os: string;
  deviceType: string;
  timezone: string;
  language: string;
  createdAt: string;
};

export type SiteSettings = {
  siteTitle: string;
  siteTagline: string;
  heroEyebrow: string;
  heroHeading: string;
  heroDescription: string;
  adminDisplayName: string;
  adminEmail: string;
  maxUploadMb: number;
  allowedExtensions: string[];
  defaultTheme: "dark" | "light";
  updatedAt: string;
};

type FileRow = {
  id: string;
  title: string;
  file_name: string;
  mime_type: string;
  blob_url: string | null;
  size_bytes: number;
  description: string;
  category: string;
  tags: string[] | null;
  download_count: number;
  sort_order?: number;
  created_at: Date;
  updated_at: Date;
};

function mapFileRow(row: FileRow): StoredFile {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    mimeType: row.mime_type,
    blobUrl: row.blob_url,
    sizeBytes: row.size_bytes,
    description: row.description ?? "",
    category: row.category || "General",
    tags: Array.isArray(row.tags) ? row.tags : [],
    downloadCount: Number(row.download_count ?? 0),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at.toISOString(),
    updatedAt: (row.updated_at ?? row.created_at).toISOString()
  };
}

type TextRow = {
  id: string;
  title: string;
  description: string;
  content: string;
  content_preview?: string;
  character_count?: number;
  category: string;
  tags: string[] | null;
  status: string;
  copy_count: number;
  sort_order?: number;
  created_at: Date;
  updated_at: Date;
};

function mapTextRow(row: TextRow): TextEntry {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    content: row.content,
    contentPreview: row.content_preview ?? row.content.slice(0, 180),
    characterCount: row.character_count ?? row.content.length,
    category: row.category || "General",
    tags: Array.isArray(row.tags) ? row.tags : [],
    status: row.status === "draft" ? "draft" : "published",
    copyCount: Number(row.copy_count ?? 0),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

export async function getFiles(): Promise<StoredFile[]> {
  const result = await queryDatabase<FileRow>(
    `SELECT id, title, file_name, mime_type, blob_url, size_bytes,
            description, category, tags, download_count, sort_order, created_at, updated_at
     FROM stored_files
     ORDER BY sort_order ASC, created_at DESC`
  );
  return result.rows.map(mapFileRow);
}

export async function getFileMeta(id: string): Promise<StoredFile | null> {
  if (!isValidUuid(id)) {
    return null;
  }
  const result = await queryDatabase<FileRow>(
    `SELECT id, title, file_name, mime_type, blob_url, size_bytes,
            description, category, tags, download_count, sort_order, created_at, updated_at
     FROM stored_files
     WHERE id = $1`,
    [id]
  );
  const row = result.rows[0];
  return row ? mapFileRow(row) : null;
}

export async function getFile(id: string) {
  if (!isValidUuid(id)) {
    return null;
  }
  const result = await queryDatabase<{
    title: string;
    file_name: string;
    mime_type: string;
    size_bytes: number;
    data: Buffer | null;
    blob_url: string | null;
  }>(
    `SELECT title, file_name, mime_type, size_bytes, data, blob_url
     FROM stored_files
     WHERE id = $1`,
    [id]
  );
  return result.rows[0] ?? null;
}

export async function createFile(input: {
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  description?: string;
  category?: string;
  tags?: string[];
  data?: Buffer;
  blobUrl?: string;
}): Promise<StoredFile | null> {
  const result = await queryDatabase<FileRow>(
    `INSERT INTO stored_files (
       title, file_name, mime_type, size_bytes, description, category, tags, data, blob_url, sort_order
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9,
       (SELECT COALESCE(MIN(sort_order), 1) - 1 FROM stored_files)
     )
     RETURNING id, title, file_name, mime_type, blob_url, size_bytes,
               description, category, tags, download_count, sort_order, created_at, updated_at`,
    [
      input.title,
      input.fileName,
      input.mimeType,
      input.sizeBytes,
      input.description ?? "",
      input.category || "General",
      input.tags ?? [],
      input.data ?? null,
      input.blobUrl ?? null
    ]
  );
  const row = result.rows[0];
  return row ? mapFileRow(row) : null;
}

export async function updateFileMetadata(input: {
  id: string;
  title: string;
  fileName?: string;
  description?: string;
  category?: string;
  tags?: string[];
}): Promise<StoredFile | null> {
  if (!isValidUuid(input.id)) {
    return null;
  }
  const result = await queryDatabase<FileRow>(
    `UPDATE stored_files
     SET title = $2,
         file_name = COALESCE($3, file_name),
         description = COALESCE($4, description),
         category = COALESCE($5, category),
         tags = COALESCE($6, tags),
         updated_at = NOW()
     WHERE id = $1
     RETURNING id, title, file_name, mime_type, blob_url, size_bytes,
               description, category, tags, download_count, created_at, updated_at`,
    [
      input.id,
      input.title,
      input.fileName ?? null,
      input.description ?? null,
      input.category ?? null,
      input.tags ?? null
    ]
  );
  const row = result.rows[0];
  return row ? mapFileRow(row) : null;
}

export async function updateFileTitle(id: string, title: string, fileName?: string) {
  await updateFileMetadata({ id, title, fileName });
}

export async function replaceStoredFileContent(input: {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  data?: Buffer;
  blobUrl?: string;
}): Promise<{ previousBlobUrl: string | null; file: StoredFile | null }> {
  if (!isValidUuid(input.id)) {
    return { previousBlobUrl: null, file: null };
  }

  const prev = await queryDatabase<{ blob_url: string | null }>(
    `SELECT blob_url FROM stored_files WHERE id = $1`,
    [input.id]
  );
  const previousBlobUrl = prev.rows[0]?.blob_url ?? null;

  const result = await queryDatabase<FileRow>(
    `UPDATE stored_files
     SET file_name = $2,
         mime_type = $3,
         size_bytes = $4,
         data = $5,
         blob_url = $6,
         updated_at = NOW()
     WHERE id = $1
     RETURNING id, title, file_name, mime_type, blob_url, size_bytes,
               description, category, tags, download_count, created_at, updated_at`,
    [
      input.id,
      input.fileName,
      input.mimeType,
      input.sizeBytes,
      input.data ?? null,
      input.blobUrl ?? null
    ]
  );

  const row = result.rows[0];
  return { previousBlobUrl, file: row ? mapFileRow(row) : null };
}

export async function incrementFileDownloadCount(id: string) {
  if (!isValidUuid(id)) {
    return;
  }
  await queryDatabase(
    `UPDATE stored_files SET download_count = download_count + 1 WHERE id = $1`,
    [id]
  );
}

export async function deleteFileReturning(id: string): Promise<{
  blobUrl: string | null;
  sizeBytes: number;
  title: string;
} | null> {
  if (!isValidUuid(id)) {
    return null;
  }
  const result = await queryDatabase<{
    blob_url: string | null;
    size_bytes: number;
    title: string;
  }>(`DELETE FROM stored_files WHERE id = $1 RETURNING blob_url, size_bytes, title`, [id]);
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return { blobUrl: row.blob_url, sizeBytes: row.size_bytes, title: row.title };
}

export async function deleteFile(id: string) {
  await deleteFileReturning(id);
}

export async function bulkDeleteFiles(ids: string[]) {
  const validIds = ids.filter(isValidUuid);
  if (validIds.length === 0) return [];
  const result = await queryDatabase<{ id: string; blob_url: string | null; title: string }>(
    `DELETE FROM stored_files WHERE id = ANY($1::uuid[]) RETURNING id, blob_url, title`,
    [validIds]
  );
  return result.rows;
}

export async function bulkUpdateFilesCategory(ids: string[], category: string) {
  const validIds = ids.filter(isValidUuid);
  if (validIds.length === 0) return 0;
  const result = await queryDatabase<{ id: string }>(
    `UPDATE stored_files
     SET category = $2, updated_at = NOW()
     WHERE id = ANY($1::uuid[])
     RETURNING id`,
    [validIds, category]
  );
  return result.rows.length;
}

export async function reorderFiles(ids: string[]) {
  const validIds = ids.filter(isValidUuid);
  if (validIds.length === 0) return;
  await queryDatabase(
    `UPDATE stored_files AS f
     SET sort_order = v.pos
     FROM (
       SELECT u.id, (u.ord - 1)::integer AS pos
       FROM unnest($1::uuid[]) WITH ORDINALITY AS u(id, ord)
     ) AS v
     WHERE f.id = v.id`,
    [validIds]
  );
}

export async function getTotalStorageBytes(): Promise<number> {
  const result = await queryDatabase<{ total: string | null }>(
    `SELECT SUM(size_bytes)::bigint AS total FROM stored_files`
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function getPdfs(): Promise<PdfItem[]> {
  const result = await queryDatabase<{
    id: string;
    title: string;
    file_name: string;
    mime_type: string;
    size_bytes: number;
    created_at: Date;
  }>(
    `SELECT id, title, file_name, mime_type, size_bytes, created_at
     FROM pdfs
     ORDER BY created_at DESC`
  );

  return result.rows.map((row) => ({
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at.toISOString()
  }));
}

export async function getPdfFile(id: string) {
  if (!isValidUuid(id)) {
    return null;
  }

  const result = await queryDatabase<{
    title: string;
    file_name: string;
    mime_type: string;
    data: Buffer;
  }>(
    `SELECT title, file_name, mime_type, data
     FROM pdfs
     WHERE id = $1`,
    [id]
  );

  return result.rows[0] ?? null;
}

export async function createPdf(input: {
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  data: Buffer;
}) {
  await queryDatabase(
    `INSERT INTO pdfs (title, file_name, mime_type, size_bytes, data)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.title, input.fileName, input.mimeType, input.sizeBytes, input.data]
  );
}

export async function deletePdf(id: string) {
  if (!isValidUuid(id)) {
    return;
  }

  await queryDatabase("DELETE FROM pdfs WHERE id = $1", [id]);
}

export async function getNote() {
  const result = await queryDatabase<{ content: string; updated_at: Date }>(
    `SELECT content, updated_at
     FROM notes
     WHERE id = 1`
  );

  return {
    content: result.rows[0]?.content ?? "",
    updatedAt: result.rows[0]?.updated_at.toISOString() ?? null
  };
}

export async function saveNote(content: string) {
  await queryDatabase(
    `INSERT INTO notes (id, content, updated_at)
     VALUES (1, $1, NOW())
     ON CONFLICT (id)
     DO UPDATE SET content = EXCLUDED.content, updated_at = NOW()`,
    [content]
  );
}

export async function getTextEntries(options?: {
  includeDrafts?: boolean;
}): Promise<TextEntry[]> {
  const includeDrafts = options?.includeDrafts ?? false;
  const result = await queryDatabase<TextRow>(
    `SELECT id, title, description, content, left(content, 180) AS content_preview,
            char_length(content) AS character_count, category, tags, status, copy_count,
            sort_order, created_at, updated_at
     FROM text_entries
     ${includeDrafts ? "" : "WHERE status = 'published'"}
     ORDER BY sort_order ASC, created_at DESC`
  );

  return result.rows.map(mapTextRow);
}

export async function getTextEntry(
  id: string,
  options?: { includeDrafts?: boolean }
): Promise<TextEntry | null> {
  if (!isValidUuid(id)) {
    return null;
  }

  const includeDrafts = options?.includeDrafts ?? true;
  const result = await queryDatabase<TextRow>(
    `SELECT id, title, description, content, category, tags, status, copy_count,
            sort_order, created_at, updated_at
     FROM text_entries
     WHERE id = $1 ${includeDrafts ? "" : "AND status = 'published'"}`,
    [id]
  );

  const row = result.rows[0];
  return row ? mapTextRow(row) : null;
}

export async function createTextEntry(input: {
  title: string;
  description?: string;
  content: string;
  category?: string;
  tags?: string[];
  status?: NoteStatus;
}): Promise<TextEntry | null> {
  const result = await queryDatabase<TextRow>(
    `INSERT INTO text_entries (title, description, content, category, tags, status, sort_order)
     VALUES (
       $1, $2, $3, $4, $5, $6,
       (SELECT COALESCE(MIN(sort_order), 1) - 1 FROM text_entries)
     )
     RETURNING id, title, description, content, category, tags, status, copy_count,
               sort_order, created_at, updated_at`,
    [
      input.title,
      input.description ?? "",
      input.content,
      input.category || "General",
      input.tags ?? [],
      input.status === "draft" ? "draft" : "published"
    ]
  );
  const row = result.rows[0];
  return row ? mapTextRow(row) : null;
}

export async function reorderTexts(ids: string[]) {
  const validIds = ids.filter(isValidUuid);
  if (validIds.length === 0) return;
  await queryDatabase(
    `UPDATE text_entries AS t
     SET sort_order = v.pos
     FROM (
       SELECT u.id, (u.ord - 1)::integer AS pos
       FROM unnest($1::uuid[]) WITH ORDINALITY AS u(id, ord)
     ) AS v
     WHERE t.id = v.id`,
    [validIds]
  );
}

export async function updateTextEntry(input: {
  id: string;
  title: string;
  description?: string;
  content: string;
  category?: string;
  tags?: string[];
  status?: NoteStatus;
}): Promise<TextEntry | null> {
  if (!isValidUuid(input.id)) {
    return null;
  }

  const result = await queryDatabase<TextRow>(
    `UPDATE text_entries
     SET title = $2,
         description = COALESCE($3, description),
         content = $4,
         category = COALESCE($5, category),
         tags = COALESCE($6, tags),
         status = COALESCE($7, status),
         updated_at = NOW()
     WHERE id = $1
     RETURNING id, title, description, content, category, tags, status, copy_count, created_at, updated_at`,
    [
      input.id,
      input.title,
      input.description ?? null,
      input.content,
      input.category ?? null,
      input.tags ?? null,
      input.status ?? null
    ]
  );
  const row = result.rows[0];
  return row ? mapTextRow(row) : null;
}

export async function duplicateTextEntry(id: string): Promise<TextEntry | null> {
  const existing = await getTextEntry(id, { includeDrafts: true });
  if (!existing) {
    return null;
  }
  return createTextEntry({
    title: `${existing.title} (Copy)`,
    description: existing.description,
    content: existing.content,
    category: existing.category,
    tags: existing.tags,
    status: "draft"
  });
}

export async function incrementTextCopyCount(id: string) {
  if (!isValidUuid(id)) {
    return;
  }
  await queryDatabase(
    `UPDATE text_entries SET copy_count = copy_count + 1 WHERE id = $1`,
    [id]
  );
}

export async function deleteTextEntryReturning(id: string): Promise<{
  id: string;
  title: string;
} | null> {
  if (!isValidUuid(id)) {
    return null;
  }

  const result = await queryDatabase<{ id: string; title: string }>(
    "DELETE FROM text_entries WHERE id = $1 RETURNING id, title",
    [id]
  );
  return result.rows[0] ?? null;
}

export async function deleteTextEntry(id: string) {
  await deleteTextEntryReturning(id);
}

export async function getCategories(): Promise<CategoryItem[]> {
  const result = await queryDatabase<{
    id: string;
    name: string;
    slug: string;
    description: string;
    created_at: Date;
  }>(`SELECT id, name, slug, description, created_at FROM categories ORDER BY name ASC`);

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? "",
    createdAt: row.created_at.toISOString()
  }));
}

export async function createCategory(input: {
  name: string;
  description?: string;
}): Promise<CategoryItem | null> {
  const name = input.name.trim().slice(0, 48);
  const slug = slugifyCategory(name);
  const result = await queryDatabase<{
    id: string;
    name: string;
    slug: string;
    description: string;
    created_at: Date;
  }>(
    `INSERT INTO categories (name, slug, description)
     VALUES ($1, $2, $3)
     ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description
     RETURNING id, name, slug, description, created_at`,
    [name, slug, (input.description ?? "").trim().slice(0, 160)]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? "",
    createdAt: row.created_at.toISOString()
  };
}

export async function renameCategory(id: string, nextName: string, description?: string) {
  if (!isValidUuid(id)) return null;
  const existing = await queryDatabase<{ name: string }>(
    `SELECT name FROM categories WHERE id = $1`,
    [id]
  );
  const oldName = existing.rows[0]?.name;
  if (!oldName) return null;

  const cleanName = nextName.trim().slice(0, 48);
  const slug = slugifyCategory(cleanName);

  const updated = await queryDatabase<{
    id: string;
    name: string;
    slug: string;
    description: string;
    created_at: Date;
  }>(
    `UPDATE categories
     SET name = $2, slug = $3, description = COALESCE($4, description)
     WHERE id = $1
     RETURNING id, name, slug, description, created_at`,
    [id, cleanName, slug, description ?? null]
  );

  if (oldName !== cleanName) {
    await Promise.all([
      queryDatabase(`UPDATE stored_files SET category = $2 WHERE category = $1`, [
        oldName,
        cleanName
      ]),
      queryDatabase(`UPDATE text_entries SET category = $2 WHERE category = $1`, [
        oldName,
        cleanName
      ])
    ]);
  }

  const row = updated.rows[0];
  return row
    ? {
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description ?? "",
        createdAt: row.created_at.toISOString()
      }
    : null;
}

export async function deleteCategory(id: string) {
  if (!isValidUuid(id)) return null;
  const deleted = await queryDatabase<{ name: string }>(
    `DELETE FROM categories WHERE id = $1 AND name <> 'General' RETURNING name`,
    [id]
  );
  const name = deleted.rows[0]?.name;
  if (!name) return null;

  await Promise.all([
    queryDatabase(`UPDATE stored_files SET category = 'General' WHERE category = $1`, [name]),
    queryDatabase(`UPDATE text_entries SET category = 'General' WHERE category = $1`, [name])
  ]);
  return name;
}

export async function removeTagGlobally(tag: string) {
  const clean = tag.trim().toLowerCase();
  if (!clean) return;
  await Promise.all([
    queryDatabase(`UPDATE stored_files SET tags = array_remove(tags, $1) WHERE $1 = ANY(tags)`, [
      clean
    ]),
    queryDatabase(`UPDATE text_entries SET tags = array_remove(tags, $1) WHERE $1 = ANY(tags)`, [
      clean
    ])
  ]);
}

export async function logAdminActivity(input: {
  action: string;
  targetType?: string;
  targetId?: string | null;
  summary: string;
  actor?: string;
  ipHash?: string | null;
}) {
  try {
    let telemetry = {
      ipAddress: "unknown",
      location: "",
      countryCode: "",
      timezone: "",
      browser: "Unknown",
      os: "Unknown",
      deviceType: "Desktop",
      language: ""
    };

    try {
      const headerStore = await headers();
      telemetry = extractRequestTelemetry(headerStore);
    } catch {
      // Ignore outside request context
    }

    const result = await queryDatabase<{ id: string }>(
      `INSERT INTO admin_activity_logs (
         action, target_type, target_id, summary, actor, ip_hash,
         ip_address, location, country_code, browser, os, device_type, timezone, language
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        input.action,
        input.targetType ?? "system",
        input.targetId ?? null,
        input.summary.slice(0, 260),
        input.actor ?? "admin",
        input.ipHash ?? null,
        telemetry.ipAddress,
        telemetry.location,
        telemetry.countryCode,
        telemetry.browser,
        telemetry.os,
        telemetry.deviceType,
        telemetry.timezone,
        telemetry.language
      ]
    );

    const logId = result.rows[0]?.id;
    if (logId && !telemetry.location && !isPrivateOrLocalIp(telemetry.ipAddress)) {
      const ipAddress = telemetry.ipAddress;
      try {
        after(async () => {
          const geo = await lookupIpGeoCached(ipAddress).catch(() => null);
          if (!geo) return;
          await queryDatabase(
            `UPDATE admin_activity_logs
             SET location = COALESCE(NULLIF($2, ''), location),
                 country_code = COALESCE(NULLIF($3, ''), country_code),
                 timezone = COALESCE(NULLIF(timezone, ''), $4)
             WHERE id = $1`,
            [logId, geo.location, geo.countryCode, geo.timezone]
          ).catch(() => undefined);
        });
      } catch {
        // Ignore if after() is unavailable
      }
    }
  } catch (error) {
    console.error("[activity] log write failed", error);
  }
}

export async function getAdminActivityLogs(limit = 60): Promise<ActivityLogItem[]> {
  const result = await queryDatabase<{
    id: string;
    action: string;
    target_type: string;
    target_id: string | null;
    summary: string;
    actor: string;
    ip_address: string;
    location: string;
    country_code: string;
    browser: string;
    os: string;
    device_type: string;
    timezone: string;
    language: string;
    created_at: Date;
  }>(
    `SELECT id, action, target_type, target_id, summary, actor,
            ip_address, location, country_code, browser, os, device_type, timezone, language,
            created_at
     FROM admin_activity_logs
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit]
  );

  return result.rows.map((row) => ({
    id: row.id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    summary: row.summary,
    actor: row.actor,
    ipAddress: row.ip_address || "Unknown",
    location: row.location || "",
    countryCode: row.country_code || "",
    browser: row.browser || "Unknown",
    os: row.os || "Unknown",
    deviceType: row.device_type || "Desktop",
    timezone: row.timezone || "",
    language: row.language || "",
    createdAt: row.created_at.toISOString()
  }));
}

export async function deleteAdminActivityLog(id: string): Promise<boolean> {
  if (!isValidUuid(id)) {
    return false;
  }
  const result = await queryDatabase<{ id: string }>(
    `DELETE FROM admin_activity_logs
     WHERE id = $1
     RETURNING id`,
    [id]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function clearAdminActivityLogs(): Promise<number> {
  const result = await queryDatabase(
    `DELETE FROM admin_activity_logs`
  );
  return result.rowCount ?? 0;
}

export async function getSiteSettings(): Promise<SiteSettings> {
  const result = await queryDatabase<{
    site_title: string;
    site_tagline: string;
    hero_eyebrow: string;
    hero_heading: string;
    hero_description: string;
    admin_display_name: string;
    admin_email: string;
    max_upload_mb: number;
    allowed_extensions: string[] | null;
    default_theme: string;
    updated_at: Date;
  }>(
    `SELECT site_title, site_tagline, hero_eyebrow, hero_heading, hero_description,
            admin_display_name, admin_email, max_upload_mb, allowed_extensions,
            default_theme, updated_at
     FROM site_settings
     WHERE id = 1`
  );

  const row = result.rows[0];
  if (!row) {
    return {
      siteTitle: "Dumpyard",
      siteTagline: "developed by a cheater for cheaters",
      heroEyebrow: "Shared Digital Library",
      heroHeading: "Your resources, ready when you need them.",
      heroDescription:
        "Browse thoughtfully organized files and formatted notes. Preview documents, search globally, and copy content in one click.",
      adminDisplayName: "Admin",
      adminEmail: "",
      maxUploadMb: 10,
      allowedExtensions: [],
      defaultTheme: "dark",
      updatedAt: new Date().toISOString()
    };
  }

  return {
    siteTitle: row.site_title,
    siteTagline: row.site_tagline,
    heroEyebrow: row.hero_eyebrow,
    heroHeading: row.hero_heading,
    heroDescription: row.hero_description,
    adminDisplayName: row.admin_display_name,
    adminEmail: row.admin_email,
    maxUploadMb: Number(row.max_upload_mb ?? 10),
    allowedExtensions: Array.isArray(row.allowed_extensions) ? row.allowed_extensions : [],
    defaultTheme: row.default_theme === "light" ? "light" : "dark",
    updatedAt: row.updated_at.toISOString()
  };
}

export async function updateSiteSettings(input: Partial<Omit<SiteSettings, "updatedAt">>) {
  const current = await getSiteSettings();
  const next: Omit<SiteSettings, "updatedAt"> = {
    siteTitle: input.siteTitle ?? current.siteTitle,
    siteTagline: input.siteTagline ?? current.siteTagline,
    heroEyebrow: input.heroEyebrow ?? current.heroEyebrow,
    heroHeading: input.heroHeading ?? current.heroHeading,
    heroDescription: input.heroDescription ?? current.heroDescription,
    adminDisplayName: input.adminDisplayName ?? current.adminDisplayName,
    adminEmail: input.adminEmail ?? current.adminEmail,
    maxUploadMb: Math.min(200, Math.max(1, Number(input.maxUploadMb ?? current.maxUploadMb))),
    allowedExtensions: input.allowedExtensions ?? current.allowedExtensions,
    defaultTheme: input.defaultTheme === "light" ? "light" : "dark"
  };

  await queryDatabase(
    `INSERT INTO site_settings (
       id, site_title, site_tagline, hero_eyebrow, hero_heading, hero_description,
       admin_display_name, admin_email, max_upload_mb, allowed_extensions, default_theme, updated_at
     )
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ON CONFLICT (id) DO UPDATE SET
       site_title = EXCLUDED.site_title,
       site_tagline = EXCLUDED.site_tagline,
       hero_eyebrow = EXCLUDED.hero_eyebrow,
       hero_heading = EXCLUDED.hero_heading,
       hero_description = EXCLUDED.hero_description,
       admin_display_name = EXCLUDED.admin_display_name,
       admin_email = EXCLUDED.admin_email,
       max_upload_mb = EXCLUDED.max_upload_mb,
       allowed_extensions = EXCLUDED.allowed_extensions,
       default_theme = EXCLUDED.default_theme,
       updated_at = NOW()`,
    [
      next.siteTitle,
      next.siteTagline,
      next.heroEyebrow,
      next.heroHeading,
      next.heroDescription,
      next.adminDisplayName,
      next.adminEmail,
      next.maxUploadMb,
      next.allowedExtensions,
      next.defaultTheme
    ]
  );

  return getSiteSettings();
}

export async function getAdminPasswordHash(): Promise<string | null> {
  const result = await queryDatabase<{ admin_password_hash: string | null }>(
    `SELECT admin_password_hash FROM site_settings WHERE id = 1`
  );
  return result.rows[0]?.admin_password_hash ?? null;
}

export async function updateAdminPasswordHash(hash: string) {
  await queryDatabase(
    `UPDATE site_settings SET admin_password_hash = $1, updated_at = NOW() WHERE id = 1`,
    [hash]
  );
}

export async function getRegularAdminPasswordHash(): Promise<string | null> {
  const result = await queryDatabase<{ regular_password_hash: string | null }>(
    `SELECT regular_password_hash FROM site_settings WHERE id = 1`
  );
  return result.rows[0]?.regular_password_hash ?? null;
}

export async function updateRegularAdminPasswordHash(hash: string) {
  await queryDatabase(
    `UPDATE site_settings SET regular_password_hash = $1, updated_at = NOW() WHERE id = 1`,
    [hash]
  );
}

export async function getRelatedResources(input: {
  excludeId: string;
  category: string;
  tags: string[];
  limit?: number;
}): Promise<{ files: StoredFile[]; notes: TextEntry[] }> {
  const limit = input.limit ?? 4;
  const [allFiles, allNotes] = await Promise.all([
    getCachedFiles(),
    getCachedPublishedTextEntries()
  ]);

  const tagSet = new Set(input.tags);
  const scoreItem = (category: string, tags: string[]) => {
    let score = category === input.category ? 2 : 0;
    for (const tag of tags) {
      if (tagSet.has(tag)) score += 3;
    }
    return score;
  };

  const relatedFiles = allFiles
    .filter((f) => f.id !== input.excludeId)
    .map((f) => ({ item: f, score: scoreItem(f.category, f.tags) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);

  const relatedNotes = allNotes
    .filter((n) => n.id !== input.excludeId)
    .map((n) => ({ item: n, score: scoreItem(n.category, n.tags) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);

  return { files: relatedFiles, notes: relatedNotes };
}

export const getCachedFiles = unstable_cache(
  async () => getFiles(),
  ["dumpyard-files"],
  { revalidate: 120, tags: ["files"] }
);

export const getCachedTextEntries = unstable_cache(
  async () => getTextEntries({ includeDrafts: true }),
  ["dumpyard-texts"],
  { revalidate: 120, tags: ["texts"] }
);

export const getCachedPublishedTextEntries = unstable_cache(
  async () => getTextEntries({ includeDrafts: false }),
  ["dumpyard-published-texts"],
  { revalidate: 120, tags: ["texts"] }
);

export const getCachedCategories = unstable_cache(
  async () => getCategories(),
  ["dumpyard-categories"],
  { revalidate: 120, tags: ["categories"] }
);

export const getCachedSiteSettings = unstable_cache(
  async () => getSiteSettings(),
  ["dumpyard-site-settings"],
  { revalidate: 120, tags: ["settings"] }
);

export const getCachedTotalStorageBytes = unstable_cache(
  async () => getTotalStorageBytes(),
  ["dumpyard-storage-bytes"],
  { revalidate: 120, tags: ["files"] }
);

export const getCachedFileMeta = unstable_cache(
  async (id: string) => getFileMeta(id),
  ["dumpyard-file-meta"],
  { revalidate: 120, tags: ["files"] }
);

export const getCachedTextEntry = unstable_cache(
  async (id: string) => getTextEntry(id, { includeDrafts: true }),
  ["dumpyard-text-entry"],
  { revalidate: 120, tags: ["texts"] }
);

export const getCachedFileTextContent = unstable_cache(
  async (id: string): Promise<string | null> => {
    const fileRecord = await getFile(id);
    if (!fileRecord) {
      return null;
    }
    if (fileRecord.data) {
      return fileRecord.data.toString("utf8");
    }
    if (fileRecord.blob_url) {
      try {
        const res = await fetch(fileRecord.blob_url, {
          signal: AbortSignal.timeout(15000)
        });
        if (res.ok) {
          return await res.text();
        }
      } catch {
        return null;
      }
    }
    return null;
  },
  ["dumpyard-file-text-content"],
  { revalidate: 300, tags: ["files"] }
);
