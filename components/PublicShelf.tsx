"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { HighlightText } from "@/components/HighlightText";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  FileIcon,
  SearchIcon
} from "@/components/Icons";
import { MotionCard, MotionList, MotionPress } from "@/components/MotionPrimitives";
import { useToast } from "@/components/ToastProvider";
import type { ContentAnalytics } from "@/lib/analytics";
import { copyToClipboard } from "@/lib/clipboard";
import type { StoredFile } from "@/lib/db";
import { formatBytes, formatShortDate } from "@/lib/format";
import {
  getFileCategory,
  isTextFile,
  type FileCategory
} from "@/lib/text-files";

type SortOrder = "custom" | "newest" | "oldest" | "views" | "downloads" | "largest";

const PAGE_SIZE = 12;
const MAX_PREFETCH_BYTES = 512 * 1024;

const TYPE_LABELS: ReadonlyArray<{ id: FileCategory; label: string }> = [
  { id: "all", label: "All Types" },
  { id: "text", label: "Text & Code" },
  { id: "documents", label: "Documents" },
  { id: "media", label: "Media" }
];

export function PublicShelf({
  analyticsById = {},
  pdfs,
  onPreviewFile
}: {
  analyticsById?: Record<string, ContentAnalytics>;
  pdfs: StoredFile[];
  onPreviewFile?: (file: StoredFile) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [loadingTextId, setLoadingTextId] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>("custom");
  const [fileTypeFilter, setFileTypeFilter] = useState<FileCategory>("all");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const textCacheRef = useRef<Map<string, string>>(new Map());
  const inflightPrefetchRef = useRef<Map<string, Promise<string | null>>>(
    new Map()
  );
  const prefetchedRoutesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => setCopiedKey(null), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  const filtered = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    const matches = pdfs.filter((pdf) => {
      if (
        fileTypeFilter !== "all" &&
        getFileCategory(pdf.fileName, pdf.mimeType) !== fileTypeFilter
      ) {
        return false;
      }
      if (!cleanQuery) {
        return true;
      }
      return `${pdf.title} ${pdf.fileName}`
        .toLowerCase()
        .includes(cleanQuery);
    });

    if (sortOrder === "custom") {
      return matches;
    }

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
    } else if (sortOrder === "downloads") {
      sorted.sort(
        (a, b) =>
          Math.max(b.downloadCount, analyticsById[b.id]?.downloads ?? 0) -
          Math.max(a.downloadCount, analyticsById[a.id]?.downloads ?? 0)
      );
    } else if (sortOrder === "largest") {
      sorted.sort((a, b) => b.sizeBytes - a.sizeBytes);
    } else {
      sorted.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
    return sorted;
  }, [
    pdfs,
    query,
    sortOrder,
    analyticsById,
    fileTypeFilter
  ]);

  const visibleFiles = filtered.slice(0, visibleLimit);
  const hasMore = filtered.length > visibleLimit;

  function fetchTextOnce(pdf: StoredFile): Promise<string | null> {
    const cached = textCacheRef.current.get(pdf.id);
    if (cached !== undefined) {
      return Promise.resolve(cached);
    }

    const existing = inflightPrefetchRef.current.get(pdf.id);
    if (existing) {
      return existing;
    }

    const promise = fetch(`/api/files/${pdf.id}?raw=1`)
      .then(async (res) => {
        if (!res.ok) return null;
        const text = await res.text();
        textCacheRef.current.set(pdf.id, text);
        return text;
      })
      .catch(() => null)
      .finally(() => {
        inflightPrefetchRef.current.delete(pdf.id);
      });

    inflightPrefetchRef.current.set(pdf.id, promise);
    return promise;
  }

  function prefetchRoute(href: string) {
    if (!prefetchedRoutesRef.current.has(href)) {
      prefetchedRoutesRef.current.add(href);
      router.prefetch(href);
    }
  }

  function prefetchText(pdf: StoredFile) {
    if (
      pdf.sizeBytes <= MAX_PREFETCH_BYTES &&
      isTextFile(pdf.fileName, pdf.mimeType) &&
      !textCacheRef.current.has(pdf.id)
    ) {
      void fetchTextOnce(pdf);
    }
  }

  async function copyFileText(pdf: StoredFile) {
    const cached = textCacheRef.current.get(pdf.id);
    if (cached !== undefined) {
      const ok = await copyToClipboard(cached);
      if (ok) {
        setCopiedKey(`text:${pdf.id}`);
        toast(`Copied "${pdf.title}"`);
        fetch("/api/analytics/copy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: pdf.id, type: "file" }),
          keepalive: true
        }).catch(() => undefined);
      } else {
        toast("Could not access clipboard", "error");
      }
      return;
    }

    setLoadingTextId(pdf.id);
    try {
      let copied = false;

      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        try {
          const blobPromise = fetchTextOnce(pdf).then((text) => {
            if (text === null) throw new Error("Failed");
            return new Blob([text], { type: "text/plain" });
          });
          await navigator.clipboard.write([
            new ClipboardItem({ "text/plain": blobPromise })
          ]);
          copied = true;
        } catch {
          copied = false;
        }
      }

      if (!copied) {
        const text = await fetchTextOnce(pdf);
        if (text !== null) {
          copied = await copyToClipboard(text);
        }
      }

      if (copied) {
        setCopiedKey(`text:${pdf.id}`);
        toast(`Copied "${pdf.title}"`);
        fetch("/api/analytics/copy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: pdf.id, type: "file" }),
          keepalive: true
        }).catch(() => undefined);
      } else {
        toast("Could not copy file text. Tap the eye icon to open.", "error");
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
        <span className="count-badge" aria-live="polite">
          {filtered.length} available
        </span>
      </div>

      <div className="shelf-toolbar">
        <label className="search-field">
          <SearchIcon />
          <span className="sr-only">Search files</span>
          <input
            onChange={(event) => {
              setQuery(event.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            placeholder="Search title or filename"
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
          <option value="custom">Featured order</option>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="views">Most viewed</option>
          <option value="downloads">Most downloaded</option>
          <option value="largest">Largest first</option>
        </select>
      </div>

      {pdfs.length > 0 ? (
        <div className="filter-chips" role="group" aria-label="Filter files by type">
          {TYPE_LABELS.map((item) => (
            <button
              aria-pressed={fileTypeFilter === item.id}
              className={fileTypeFilter === item.id ? "filter-chip active" : "filter-chip"}
              key={item.id}
              onClick={() => {
                setFileTypeFilter(item.id);
                setVisibleLimit(PAGE_SIZE);
              }}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="pdf-list">
        {visibleFiles.length === 0 ? (
          <div className="empty">
            <FileIcon className="empty-icon" />
            <strong>
              {pdfs.length === 0 ? "No files yet" : "No matches found"}
            </strong>
            <span>
              {pdfs.length === 0
                ? "Uploaded files will appear here with their size and time."
                : "Try a different title, filename, or filter."}
            </span>
          </div>
        ) : (
          <MotionList>
            {visibleFiles.map((pdf) => {
              const analytics = analyticsById[pdf.id] ?? {
                totalViews: 0,
                uniqueViews: 0,
                downloads: 0,
                copies: 0,
                lastViewed: null
              };
              const downloads = Math.max(pdf.downloadCount, analytics.downloads);
              const textReadable = isTextFile(pdf.fileName, pdf.mimeType);
              const isTextCopied = copiedKey === `text:${pdf.id}`;

              return (
                <MotionCard className="card content-card" key={pdf.id}>
                  <div className="resource-icon file-type-icon">
                    <strong>{pdf.fileName.split(".").pop()?.toUpperCase() || "FILE"}</strong>
                  </div>
                  <div className="card-copy">
                    <h4>
                      {textReadable ? (
                        <Link
                          className="card-title-link"
                          href={`/files/${pdf.id}`}
                          onFocus={() => prefetchRoute(`/files/${pdf.id}`)}
                          onMouseEnter={() => prefetchRoute(`/files/${pdf.id}`)}
                          onTouchStart={() => prefetchRoute(`/files/${pdf.id}`)}
                          prefetch={false}
                        >
                          <HighlightText query={query} text={pdf.title} />
                        </Link>
                      ) : (
                        <button
                          className="card-title-btn"
                          onClick={() => onPreviewFile?.(pdf)}
                          type="button"
                        >
                          <HighlightText query={query} text={pdf.title} />
                        </button>
                      )}
                    </h4>
                    <p className="file-subtitle">
                      <HighlightText query={query} text={pdf.fileName} />
                    </p>
                    <div className="public-meta-row">
                      <span>{formatBytes(pdf.sizeBytes)}</span>
                      <span aria-hidden="true">•</span>
                      <span>
                        <EyeIcon /> {analytics.totalViews} views
                      </span>
                      <span aria-hidden="true">•</span>
                      <span>
                        <DownloadIcon /> {downloads}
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
                            aria-label="Open file reader"
                            className="icon-btn primary"
                            href={`/files/${pdf.id}`}
                            onFocus={() => prefetchRoute(`/files/${pdf.id}`)}
                            onMouseEnter={() => prefetchRoute(`/files/${pdf.id}`)}
                            onTouchStart={() => prefetchRoute(`/files/${pdf.id}`)}
                            prefetch={false}
                            title="Open file reader"
                          >
                            <EyeIcon />
                          </Link>
                        </MotionPress>
                        <MotionPress>
                          <button
                            className={
                              isTextCopied ? "btn compact copied" : "btn compact"
                            }
                            disabled={loadingTextId === pdf.id}
                            onClick={() => copyFileText(pdf)}
                            onFocus={() => prefetchText(pdf)}
                            onMouseEnter={() => prefetchText(pdf)}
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
                      <MotionPress>
                        <button
                          aria-label="Preview file"
                          className="icon-btn primary"
                          onClick={() => onPreviewFile?.(pdf)}
                          title="Preview file"
                          type="button"
                        >
                          <EyeIcon />
                        </button>
                      </MotionPress>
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

      {hasMore ? (
        <div className="shelf-pagination">
          <button
            className="btn compact"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            type="button"
          >
            Load more files ({filtered.length - visibleLimit} remaining)
          </button>
        </div>
      ) : null}
    </section>
  );
}
