import { getFileExtension } from "@/lib/text-files";

const BLOCKED_EXTENSIONS = new Set([
  "exe",
  "dll",
  "bat",
  "cmd",
  "com",
  "msi",
  "msp",
  "scr",
  "pif",
  "vbs",
  "vbe",
  "jse",
  "wsf",
  "wsh",
  "hta",
  "cpl",
  "reg"
]);

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop()?.trim() ?? "";
  return base.replace(/[\u0000-\u001f<>:"/\\|?*]/g, "").slice(0, 255);
}

export function sanitizeTextInput(value: string, maxLength = 200): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, maxLength);
}

export function normalizeCategory(value: string | undefined | null): string {
  const clean = sanitizeTextInput(String(value ?? ""), 48);
  return clean || "General";
}

export function normalizeTags(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ""))
    : typeof raw === "string"
      ? raw.split(",")
      : [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const clean = part
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_ ]/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 28);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
      if (result.length >= 12) break;
    }
  }

  return result;
}

export function normalizeExtensionsList(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ""))
    : typeof raw === "string"
      ? raw.split(/[\s,;]+/)
      : [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const clean = part.trim().toLowerCase().replace(/^\./, "").replace(/[^a-z0-9]/g, "");
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }

  return result;
}

export function validateUploadFile(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  maxUploadMb: number;
  allowedExtensions: string[];
}): { ok: true } | { ok: false; error: string; status: number } {
  if (!input.fileName) {
    return { ok: false, error: "Choose a file with a valid filename.", status: 400 };
  }

  if (input.sizeBytes <= 0) {
    return { ok: false, error: "Cannot upload an empty file.", status: 400 };
  }

  const maxBytes = Math.max(1, input.maxUploadMb) * 1024 * 1024;
  if (input.sizeBytes > maxBytes) {
    return {
      ok: false,
      error: `Files are limited to ${input.maxUploadMb} MB.`,
      status: 413
    };
  }

  const ext = getFileExtension(input.fileName);
  if (ext && BLOCKED_EXTENSIONS.has(ext) && !input.allowedExtensions.includes(ext)) {
    return {
      ok: false,
      error: `Executable files (.${ext}) are blocked for security.`,
      status: 400
    };
  }

  if (input.allowedExtensions.length > 0) {
    if (!ext || !input.allowedExtensions.includes(ext)) {
      return {
        ok: false,
        error: `Only these formats are allowed: ${input.allowedExtensions.map((e) => `.${e}`).join(", ")}.`,
        status: 400
      };
    }
  }

  if (input.mimeType.includes("x-msdownload") || input.mimeType.includes("x-dosexec")) {
    return {
      ok: false,
      error: "Executable MIME types are not permitted.",
      status: 400
    };
  }

  return { ok: true };
}

export function slugifyCategory(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "general";
}
