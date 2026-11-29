const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "csv",
  "tsv",
  "log",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "tsx",
  "py",
  "html",
  "htm",
  "css",
  "scss",
  "sass",
  "less",
  "xml",
  "svg",
  "yaml",
  "yml",
  "sql",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "bat",
  "cmd",
  "ini",
  "cfg",
  "conf",
  "env",
  "toml",
  "java",
  "c",
  "cpp",
  "cc",
  "h",
  "hpp",
  "go",
  "rs",
  "php",
  "rb",
  "swift",
  "kt",
  "kts",
  "r",
  "lua",
  "dockerfile",
  "gitignore",
  "txtlog"
]);

const TEXT_MIME_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/xml",
  "application/javascript",
  "application/x-javascript",
  "application/typescript",
  "application/x-sh",
  "application/x-yaml",
  "application/yaml",
  "application/sql",
  "application/csv"
]);

const DOCUMENT_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "odt",
  "ods",
  "odp",
  "rtf",
  "epub"
]);

const MEDIA_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "avif",
  "bmp",
  "ico",
  "mp3",
  "wav",
  "ogg",
  "m4a",
  "flac",
  "aac",
  "mp4",
  "webm",
  "mov",
  "mkv"
]);

export type FileCategory = "all" | "documents" | "text" | "media" | "other";

export function getFileExtension(fileName: string): string {
  const clean = fileName.trim().toLowerCase();
  const base = clean.split(/[\\/]/).pop() ?? clean;
  if (base === "dockerfile" || base === ".gitignore" || base === ".env") {
    return base.replace(/^\./, "");
  }
  const lastDot = base.lastIndexOf(".");
  return lastDot >= 0 ? base.slice(lastDot + 1) : "";
}

export function isTextFile(fileName: string, mimeType?: string | null): boolean {
  const normalizedMime = (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalizedMime.startsWith("text/") || TEXT_MIME_TYPES.has(normalizedMime)) {
    return true;
  }
  const ext = getFileExtension(fileName);
  return ext.length > 0 && TEXT_EXTENSIONS.has(ext);
}

export function getFileCategory(
  fileName: string,
  mimeType?: string | null
): Exclude<FileCategory, "all"> {
  if (isTextFile(fileName, mimeType)) {
    return "text";
  }
  const ext = getFileExtension(fileName);
  const normalizedMime = (mimeType ?? "").toLowerCase();
  if (DOCUMENT_EXTENSIONS.has(ext) || normalizedMime === "application/pdf") {
    return "documents";
  }
  if (
    MEDIA_EXTENSIONS.has(ext) ||
    normalizedMime.startsWith("image/") ||
    normalizedMime.startsWith("audio/") ||
    normalizedMime.startsWith("video/")
  ) {
    return "media";
  }
  return "other";
}

export function countWordsAndLines(content: string) {
  const trimmed = content.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const lines = content ? content.split(/\r\n|\r|\n/).length : 0;
  const readingMinutes = Math.max(1, Math.ceil(words / 200));
  return {
    words,
    lines,
    characters: content.length,
    readingMinutes
  };
}
