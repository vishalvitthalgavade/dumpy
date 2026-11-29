export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "paragraph"; text: string }
  | { type: "blockquote"; text: string }
  | { type: "code"; language: string; code: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" };

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    // Fenced code block
    const codeMatch = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(trimmed);
    if (codeMatch) {
      const language = (codeMatch[1] || "text").toLowerCase();
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test((lines[index] ?? "").trim())) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      index += 1;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4;
      blocks.push({ type: "heading", level, text: headingMatch[2].trim() });
      index += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (index < lines.length && (lines[index] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[index] ?? "").trim().replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "blockquote", text: quoteLines.join(" ") });
      continue;
    }

    // Table (header row + separator row)
    if (
      trimmed.includes("|") &&
      index + 1 < lines.length &&
      /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[index + 1] ?? "")
    ) {
      const splitCells = (row: string) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());

      const headers = splitCells(trimmed);
      index += 2;
      const rows: string[][] = [];
      while (
        index < lines.length &&
        (lines[index] ?? "").trim().includes("|") &&
        (lines[index] ?? "").trim() !== ""
      ) {
        rows.push(splitCells(lines[index] ?? ""));
        index += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Unordered or ordered list
    const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      while (index < lines.length) {
        const current = (lines[index] ?? "").trim();
        const match = ordered
          ? /^\d+\.\s+(.+)$/.exec(current)
          : /^[-*+]\s+(.+)$/.exec(current);
        if (!match) break;
        items.push(match[1].trim());
        index += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // Paragraph (coalesce contiguous plain lines)
    const paraLines: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? "";
      const currentTrim = current.trim();
      if (
        !currentTrim ||
        /^```/.test(currentTrim) ||
        /^(#{1,4})\s+/.test(currentTrim) ||
        currentTrim.startsWith(">") ||
        /^[-*+]\s+/.test(currentTrim) ||
        /^\d+\.\s+/.test(currentTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(currentTrim)
      ) {
        break;
      }
      paraLines.push(current);
      index += 1;
    }
    blocks.push({ type: "paragraph", text: paraLines.join("\n") });
  }

  return blocks;
}

export function isSafeHref(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) {
    return !trimmed.startsWith("//");
  }
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "strong"; value: string }
  | { type: "em"; value: string }
  | { type: "code"; value: string }
  | { type: "link"; label: string; href: string };

export function tokenizeInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[([^\]]+)\]\(([^)\s]+)\))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", value: text.slice(lastIndex, match.index) });
    }
    const full = match[0];
    if (full.startsWith("`")) {
      tokens.push({ type: "code", value: full.slice(1, -1) });
    } else if (full.startsWith("**")) {
      tokens.push({ type: "strong", value: full.slice(2, -2) });
    } else if (full.startsWith("*")) {
      tokens.push({ type: "em", value: full.slice(1, -1) });
    } else if (full.startsWith("[")) {
      const label = match[2] ?? "";
      const href = match[3] ?? "";
      if (isSafeHref(href)) {
        tokens.push({ type: "link", label, href });
      } else {
        tokens.push({ type: "text", value: label });
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", value: text.slice(lastIndex) });
  }

  return tokens;
}

export type CodeToken = {
  type: "plain" | "keyword" | "string" | "comment" | "number";
  value: string;
};

const KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "function",
  "return",
  "async",
  "await",
  "import",
  "from",
  "export",
  "default",
  "if",
  "else",
  "for",
  "while",
  "switch",
  "case",
  "break",
  "continue",
  "try",
  "catch",
  "finally",
  "throw",
  "new",
  "class",
  "extends",
  "interface",
  "type",
  "true",
  "false",
  "null",
  "undefined",
  "def",
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE",
  "CREATE",
  "TABLE",
  "JOIN",
  "LEFT",
  "GROUP",
  "ORDER",
  "BY",
  "LIMIT",
  "select",
  "from",
  "where",
  "insert",
  "update",
  "delete"
]);

export function highlightCodeLine(line: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const regex =
    /(\/\/.*$|#.*$|--.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "plain", value: line.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith("//") || token.startsWith("#") || token.startsWith("--")) {
      tokens.push({ type: "comment", value: token });
    } else if (
      token.startsWith('"') ||
      token.startsWith("'") ||
      token.startsWith("`")
    ) {
      tokens.push({ type: "string", value: token });
    } else if (/^\d/.test(token)) {
      tokens.push({ type: "number", value: token });
    } else if (KEYWORDS.has(token)) {
      tokens.push({ type: "keyword", value: token });
    } else {
      tokens.push({ type: "plain", value: token });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ type: "plain", value: line.slice(lastIndex) });
  }

  return tokens;
}
