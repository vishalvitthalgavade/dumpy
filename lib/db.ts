import { unstable_cache } from "next/cache";
import { Pool } from "pg";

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
  // Fast-path check: skip heavy DDL and pdfs->stored_files copy when already provisioned.
  const check = await runPoolQuery<{ ready: boolean }>(`
    SELECT (
      to_regclass('public.stored_files') IS NOT NULL
      AND to_regclass('public.text_entries') IS NOT NULL
      AND to_regclass('public.visitor_page_visits') IS NOT NULL
      AND to_regclass('public.visitor_page_visits_path_pattern_idx') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'stored_files'
          AND column_name = 'blob_url'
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
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS blob_url TEXT;
    ALTER TABLE stored_files ALTER COLUMN data DROP NOT NULL;

    CREATE INDEX IF NOT EXISTS stored_files_created_at_idx
      ON stored_files (created_at);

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
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS text_entries_created_at_idx
      ON text_entries (created_at DESC);

    CREATE TABLE IF NOT EXISTS visitor_identities (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      visitor_key TEXT NOT NULL UNIQUE,
      ip_hash TEXT NOT NULL,
      user_agent_hash TEXT NOT NULL,
      session_id TEXT NOT NULL,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_unique_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      unique_visit_count INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS visitor_page_visits (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      visitor_id UUID NOT NULL REFERENCES visitor_identities(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS visitor_page_visits_created_at_idx
      ON visitor_page_visits (created_at);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_visitor_id_idx
      ON visitor_page_visits (visitor_id);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_path_idx
      ON visitor_page_visits (path);

    CREATE INDEX IF NOT EXISTS visitor_page_visits_path_pattern_idx
      ON visitor_page_visits (path text_pattern_ops);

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
    // A transient database startup failure must not poison this process forever.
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
  createdAt: string;
  blobUrl?: string | null;
};

export async function getFiles(): Promise<StoredFile[]> {
  const result = await queryDatabase<{
    id: string; title: string; file_name: string; mime_type: string; blob_url: string | null;
    size_bytes: number; created_at: Date;
  }>(`SELECT id, title, file_name, mime_type, blob_url, size_bytes, created_at
      FROM stored_files ORDER BY created_at DESC`);
  return result.rows.map((row) => ({
    id: row.id, title: row.title, fileName: row.file_name, mimeType: row.mime_type, blobUrl: row.blob_url,
    sizeBytes: row.size_bytes, createdAt: row.created_at.toISOString()
  }));
}

export async function getFileMeta(id: string): Promise<StoredFile | null> {
  if (!isValidUuid(id)) {
    return null;
  }
  const result = await queryDatabase<{
    id: string; title: string; file_name: string; mime_type: string; blob_url: string | null;
    size_bytes: number; created_at: Date;
  }>(
    `SELECT id, title, file_name, mime_type, blob_url, size_bytes, created_at
     FROM stored_files WHERE id = $1`,
    [id]
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id, title: row.title, fileName: row.file_name, mimeType: row.mime_type, blobUrl: row.blob_url,
    sizeBytes: row.size_bytes, createdAt: row.created_at.toISOString()
  };
}

export async function getFile(id: string) {
  if (!isValidUuid(id)) {
    return null;
  }
  const result = await queryDatabase<{
    title: string; file_name: string; mime_type: string; size_bytes: number; data: Buffer | null; blob_url: string | null;
  }>(`SELECT title, file_name, mime_type, size_bytes, data, blob_url FROM stored_files WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function createFile(input: {
  title: string; fileName: string; mimeType: string; sizeBytes: number; data?: Buffer; blobUrl?: string;
}): Promise<StoredFile | null> {
  const result = await queryDatabase<{
    id: string;
    title: string;
    file_name: string;
    mime_type: string;
    blob_url: string | null;
    size_bytes: number;
    created_at: Date;
  }>(
    `INSERT INTO stored_files (title, file_name, mime_type, size_bytes, data, blob_url)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, title, file_name, mime_type, blob_url, size_bytes, created_at`,
    [input.title, input.fileName, input.mimeType, input.sizeBytes, input.data ?? null, input.blobUrl ?? null]
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    mimeType: row.mime_type,
    blobUrl: row.blob_url,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at.toISOString()
  };
}

export async function deleteFileReturning(id: string): Promise<{
  blobUrl: string | null;
  sizeBytes: number;
} | null> {
  if (!isValidUuid(id)) {
    return null;
  }
  const result = await queryDatabase<{ blob_url: string | null; size_bytes: number }>(
    `DELETE FROM stored_files WHERE id = $1 RETURNING blob_url, size_bytes`,
    [id]
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return { blobUrl: row.blob_url, sizeBytes: row.size_bytes };
}

export async function deleteFile(id: string) {
  await deleteFileReturning(id);
}

export async function updateFileTitle(id: string, title: string, fileName?: string) {
  if (!isValidUuid(id)) {
    return;
  }
  if (fileName) {
    await queryDatabase(
      `UPDATE stored_files SET title = $2, file_name = $3 WHERE id = $1`,
      [id, title, fileName]
    );
    return;
  }
  await queryDatabase(
    `UPDATE stored_files SET title = $2 WHERE id = $1`,
    [id, title]
  );
}

export async function getTotalStorageBytes(): Promise<number> {
  const result = await queryDatabase<{ total: string | null }>(
    `SELECT SUM(size_bytes)::bigint AS total FROM stored_files`
  );
  return Number(result.rows[0]?.total ?? 0);
}

export type PdfItem = {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export type TextEntry = {
  id: string;
  title: string;
  content: string;
  contentPreview: string;
  characterCount: number;
  createdAt: string;
  updatedAt: string;
};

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

export async function getTextEntries(): Promise<TextEntry[]> {
  const result = await queryDatabase<{
    id: string;
    title: string;
    content: string;
    content_preview: string;
    character_count: number;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, title, content, left(content, 180) AS content_preview,
            char_length(content) AS character_count, created_at, updated_at
     FROM text_entries
     ORDER BY created_at DESC`
  );

  return result.rows.map((row) => ({
    id: row.id,
    title: row.title,
    content: row.content,
    contentPreview: row.content_preview,
    characterCount: row.character_count,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  }));
}

export async function getTextEntry(id: string): Promise<TextEntry | null> {
  if (!isValidUuid(id)) {
    return null;
  }

  const result = await queryDatabase<{
    id: string;
    title: string;
    content: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, title, content, created_at, updated_at
     FROM text_entries
     WHERE id = $1`,
    [id]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    title: row.title,
    content: row.content,
    contentPreview: row.content.slice(0, 180),
    characterCount: row.content.length,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

export async function createTextEntry(input: {
  title: string;
  content: string;
}): Promise<TextEntry | null> {
  const result = await queryDatabase<{
    id: string;
    title: string;
    content: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `INSERT INTO text_entries (title, content)
     VALUES ($1, $2)
     RETURNING id, title, content, created_at, updated_at`,
    [input.title, input.content]
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    contentPreview: row.content.slice(0, 180),
    characterCount: row.content.length,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

export async function updateTextEntry(input: {
  id: string;
  title: string;
  content: string;
}) {
  if (!isValidUuid(input.id)) {
    return;
  }

  await queryDatabase(
    `UPDATE text_entries
     SET title = $2, content = $3, updated_at = NOW()
     WHERE id = $1`,
    [input.id, input.title, input.content]
  );
}

export async function deleteTextEntryReturning(id: string): Promise<boolean> {
  if (!isValidUuid(id)) {
    return false;
  }

  const result = await queryDatabase<{ id: string }>(
    "DELETE FROM text_entries WHERE id = $1 RETURNING id",
    [id]
  );
  return result.rows.length > 0;
}

export async function deleteTextEntry(id: string) {
  await deleteTextEntryReturning(id);
}

export const getCachedFiles = unstable_cache(
  async () => getFiles(),
  ["dumpyard-files"],
  { revalidate: 120, tags: ["files"] }
);

export const getCachedTextEntries = unstable_cache(
  async () => getTextEntries(),
  ["dumpyard-texts"],
  { revalidate: 120, tags: ["texts"] }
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
  async (id: string) => getTextEntry(id),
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
