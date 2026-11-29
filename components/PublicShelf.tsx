"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  FileIcon,
  SearchIcon,
  TextIcon
} from "@/components/Icons";
import { MotionCard, MotionList, MotionPress } from "@/components/MotionPrimitives";
import type { ContentAnalytics } from "@/lib/analytics";
import { copyToClipboard } from "@/lib/clipboard";
import type { StoredFile } from "@/lib/db";
import { formatBytes, formatShortDate } from "@/lib/format";
import {
  getFileCategory,
  isTextFile,
  type FileCategory
} from "@/lib/text-files";

type SortOrder = "newest" | "oldest" | "views";

const CATEGORY_LABELS: ReadonlyArray<{ id: FileCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "text", label: "Text & Code" },
  { id: "documents", label: "Documents" },
  { id: "media", label: "Media" }
];

export function PublicShelf({
  analyticsById = {},
  pdfs
}: {
  analyticsById?: Record<string, ContentAnalytics>;
  pdfs: StoredFile[];
}) {
  const [query, setQuery] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [loadingTextId, setLoadingTextId] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [category, setCategory] = useState<FileCategory>("all");

  const filtered = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    const matches = pdfs.filter((pdf) => {
      if (category !== "all" && getFileCategory(pdf.fileName, pdf.mimeType) !== category) {
        return false;
      }
      if (!cleanQuery) {
        return true;
      }
      return `${pdf.title} ${pdf.fileName}`.toLowerCase().includes(cleanQuery);
    });

    const sorted = [...matches];
    if (sortOrder === "oldest") {
      sorted.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
    } else if (sortOrder === "views") {
      sorted.sort(
        (a, b) =>
          (analyticsById[b.id]?.totalViews ?? 0) -
          (analyticsById[a.id]?.totalViews ?? 0)
      );
    } else {
      sorted.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
    return sorted;
  }, [pdfs, query, sortOrder, analyticsById, category]);

  async function copyLink(pdf: StoredFile) {
    const targetPath = isTextFile(pdf.fileName, pdf.mimeType)
      ? `/files/${pdf.id}`
      : `/api/files/${pdf.id}`;
    const ok = await copyToClipboard(`${window.location.origin}${targetPath}`);
    if (ok) {
      setCopiedKey(`link:${pdf.id}`);
      window.setTimeout(() => setCopiedKey(null), 1500);
    }
  }

  async function copyFileText(pdf: StoredFile) {
    setLoadingTextId(pdf.id);
    try {
      const url = `/api/files/${pdf.id}?raw=1`;
      let copied = false;

      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        try {
          const textPromise = fetch(url).then(async (res) => {
            if (!res.ok) throw new Error("Failed");
            return new Blob([await res.text()], { type: "text/plain" });
          });
          await navigator.clipboard.write([
            new ClipboardItem({ "text/plain": textPromise })
          ]);
          copied = true;
        } catch {
          copied = false;
        }
      }

      if (!copied) {
        const res = await fetch(url);
        if (res.ok) {
          const text = await res.text();
          copied = await copyToClipboard(text);
        }
      }

      if (copied) {
        setCopiedKey(`text:${pdf.id}`);
        window.setTimeout(() => setCopiedKey(null), 1600);
      }
    } finally {
      setLoadingTextId(null);
    }
  }

  return (
    <section className="shelf-section">
      <div className="section-title">
        <div>
          <p className="kicker">Library</p>
          <h3>File Shelf</h3>
        </div>
        <span className="muted">{filtered.length} available</span>
      </div>

      <div className="shelf-toolbar">
        <label className="search-field">
          <SearchIcon />
          <span className="sr-only">Search files</span>
          <input
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Type a title or filename"
            type="search"
            value={query}
          />
        </label>
        <select
          aria-label="Sort files"
          className="sort-select"
          onChange={(event) => setSortOrder(event.target.value as SortOrder)}
          value={sortOrder}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="views">Most viewed</option>
        </select>
      </div>

      {pdfs.length > 0 ? (
        <div className="filter-chips" role="group" aria-label="Filter files by type">
          {CATEGORY_LABELS.map((item) => (
            <button
              aria-pressed={category === item.id}
              className={category === item.id ? "filter-chip active" : "filter-chip"}
              key={item.id}
              onClick={() => setCategory(item.id)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="pdf-list">
        {filtered.length === 0 ? (
          <div className="empty">
            <FileIcon className="empty-icon" />
            <strong>{pdfs.length === 0 ? "No files yet" : "No matches found"}</strong>
            <span>
              {pdfs.length === 0
                ? "Uploaded files will appear here with their size and time."
                : "Try a different title, filename, or filter."}
            </span>
          </div>
        ) : (
          <MotionList>
            {filtered.map((pdf) => {
              const analytics = analyticsById[pdf.id] ?? {
                totalViews: 0,
                uniqueViews: 0,
                lastViewed: null
              };
              const textReadable = isTextFile(pdf.fileName, pdf.mimeType);
              const isTextCopied = copiedKey === `text:${pdf.id}`;
              const isLinkCopied = copiedKey === `link:${pdf.id}`;

              return (
                <MotionCard className="card content-card" key={pdf.id}>
                  <div className="resource-icon file-type-icon">
                    <strong>{pdf.fileName.split(".").pop()?.toUpperCase() || "FILE"}</strong>
                  </div>
                  <div className="card-copy">
                    <h4>
                      {textReadable ? (
                        <Link className="card-title-link" href={`/files/${pdf.id}`}>
                          {pdf.title}
                        </Link>
                      ) : (
                        pdf.title
                      )}
                    </h4>
                    <p>{pdf.fileName}</p>
                    <div className="public-meta-row">
                      <span>{formatBytes(pdf.sizeBytes)}</span>
                      <span aria-hidden="true">•</span>
                      <span>
                        <EyeIcon /> {analytics.totalViews} views
                      </span>
                      <span aria-hidden="true">•</span>
                      <span>Saved {formatShortDate(pdf.createdAt)}</span>
                    </div>
                  </div>
                  <div className="card-actions">
                    {textReadable ? (
                      <>
                        <MotionPress>
                          <Link
                            className="btn compact primary"
                            href={`/files/${pdf.id}`}
                            title="Read text file"
                          >
                            <TextIcon />
                            <span>Read</span>
                          </Link>
                        </MotionPress>
                        <MotionPress>
                          <button
                            className={
                              isTextCopied ? "btn compact copied" : "btn compact"
                            }
                            disabled={loadingTextId === pdf.id}
                            onClick={() => copyFileText(pdf)}
                            title={isTextCopied ? "Copied text" : "Copy file text"}
                            type="button"
                          >
                            {isTextCopied ? <CheckIcon /> : <CopyIcon />}
                            <span>
                              {loadingTextId === pdf.id
                                ? "Copying…"
                                : isTextCopied
                                  ? "Copied"
                                  : "Copy text"}
                            </span>
                          </button>
                        </MotionPress>
                      </>
                    ) : (
                      <>
                        <MotionPress>
                          <a
                            className="icon-btn primary"
                            href={`/api/files/${pdf.id}`}
                            title="Open file"
                          >
                            <EyeIcon />
                          </a>
                        </MotionPress>
                        <MotionPress>
                          <button
                            className={
                              isLinkCopied ? "icon-btn copied" : "icon-btn"
                            }
                            onClick={() => copyLink(pdf)}
                            title={isLinkCopied ? "Copied" : "Copy link"}
                            type="button"
                          >
                            {isLinkCopied ? <CheckIcon /> : <CopyIcon />}
                            <span className="sr-only">
                              {isLinkCopied ? "Copied" : "Copy link"}
                            </span>
                          </button>
                        </MotionPress>
                      </>
                    )}
                    <MotionPress>
                      <a
                        aria-label="Download file"
                        className="btn compact"
                        href={`/api/files/${pdf.id}?download=1`}
                        title="Download file"
                      >
                        <DownloadIcon />
                        <span>Download</span>
                      </a>
                    </MotionPress>
                  </div>
                </MotionCard>
              );
            })}
          </MotionList>
        )}
      </div>
    </section>
  );
}
