"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  FileIcon,
  SearchIcon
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

const PAGE_SIZE = 30;
const MAX_PREFETCH_BYTES = 512 * 1024;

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
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyError, setCopyError] = useState("");
  const [loadingTextId, setLoadingTextId] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [category, setCategory] = useState<FileCategory>("all");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const textCacheRef = useRef<Map<string, string>>(new Map());
  const inflightPrefetchRef = useRef<Map<string, Promise<string | null>>>(
    new Map()
  );
  const copyTimerRef = useRef<number | null>(null);
  const prefetchedRoutesRef = useRef<Set<string>>(new Set());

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

  function setCopiedFeedback(key: string) {
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    setCopiedKey(key);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1500);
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

  async function copyLink(pdf: StoredFile) {
    setCopyError("");
    const targetPath = isTextFile(pdf.fileName, pdf.mimeType)
      ? `/files/${pdf.id}`
      : `/api/files/${pdf.id}`;
    const ok = await copyToClipboard(`${window.location.origin}${targetPath}`);
    if (ok) {
      setCopiedFeedback(`link:${pdf.id}`);
    } else {
      setCopyError("Could not access clipboard on this browser.");
    }
  }

  async function copyFileText(pdf: StoredFile) {
    setCopyError("");
    const cached = textCacheRef.current.get(pdf.id);
    if (cached !== undefined) {
      const ok = await copyToClipboard(cached);
      if (ok) {
        setCopiedFeedback(`text:${pdf.id}`);
      } else {
        setCopyError("Could not access clipboard. Open Read to select and copy.");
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
        setCopiedFeedback(`text:${pdf.id}`);
      } else {
        setCopyError("Could not copy file text. Tap Read to open and copy.");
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
        <span className="muted" aria-live="polite">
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
              onClick={() => {
                setCategory(item.id);
                setVisibleLimit(PAGE_SIZE);
              }}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {copyError ? (
        <p className="toast error shelf-error-toast" role="alert">
          {copyError}
        </p>
      ) : null}

      <div className="pdf-list">
        {visibleFiles.length === 0 ? (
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
            {visibleFiles.map((pdf) => {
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
                        <Link
                          className="card-title-link"
                          href={`/files/${pdf.id}`}
                          onFocus={() => prefetchRoute(`/files/${pdf.id}`)}
                          onMouseEnter={() => prefetchRoute(`/files/${pdf.id}`)}
                          onTouchStart={() => prefetchRoute(`/files/${pdf.id}`)}
                          prefetch={false}
                        >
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
                            aria-label="Read text file"
                            className="icon-btn primary"
                            href={`/files/${pdf.id}`}
                            onFocus={() => prefetchRoute(`/files/${pdf.id}`)}
                            onMouseEnter={() => prefetchRoute(`/files/${pdf.id}`)}
                            onTouchStart={() => prefetchRoute(`/files/${pdf.id}`)}
                            prefetch={false}
                            title="Read text file"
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

      {hasMore ? (
        <div className="shelf-pagination">
          <button
            className="btn compact"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            type="button"
          >
            Show more ({filtered.length - visibleLimit} remaining)
          </button>
        </div>
      ) : null}
    </section>
  );
}
