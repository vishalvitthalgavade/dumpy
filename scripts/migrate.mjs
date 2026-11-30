import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("localhost")
    ? false
    : { rejectUnauthorized: false }
});

// NOTE: Keep in sync with lib/db.ts (runSchemaInitialization).
await pool.query(`
  CREATE EXTENSION IF NOT EXISTS pgcrypto;

  CREATE TABLE IF NOT EXISTS pdfs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'application/pdf',
    size_bytes INTEGER NOT NULL,
    data BYTEA,
    blob_url TEXT,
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

await pool.end();
console.log("Dumpyard database is ready.");
