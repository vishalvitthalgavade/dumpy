"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  SearchIcon,
  TextIcon
} from "@/components/Icons";
import { MotionCard, MotionList, MotionPress } from "@/components/MotionPrimitives";
import type { ContentAnalytics } from "@/lib/analytics";
import { copyToClipboard } from "@/lib/clipboard";
import type { TextEntry } from "@/lib/db";
import { formatShortDate } from "@/lib/format";

type SortOrder = "newest" | "oldest" | "views" | "longest";

const PAGE_SIZE = 30;
export const PENDING_NOTE_STORAGE_KEY = "dumpyard_pending_note";

export type PendingNotePayload = {
  id: string;
  title: string;
  content: string;
  characterCount: number;
  createdAt: string;
  views: number;
};

export function TextShelf({
  analyticsById = {},
  entries
}: {
  analyticsById?: Record<string, ContentAnalytics>;
  entries: TextEntry[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const copyTimerRef = useRef<number | null>(null);
  const prefetchedRoutesRef = useRef<Set<string>>(new Set());

  const filtered = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    const matches = !cleanQuery
      ? entries
      : entries.filter((entry) =>
          `${entry.title} ${entry.content}`.toLowerCase().includes(cleanQuery)
        );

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
    } else if (sortOrder === "longest") {
      sorted.sort((a, b) => b.characterCount - a.characterCount);
    } else {
      sorted.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
    return sorted;
  }, [entries, query, sortOrder, analyticsById]);

  const visibleEntries = filtered.slice(0, visibleLimit);
  const hasMore = filtered.length > visibleLimit;

  useEffect(() => {
    const topRoutes = entries.slice(0, 4).map((entry) => `/texts/${entry.id}`);
    if (topRoutes.length === 0) return;

    const timer = window.setTimeout(() => {
      for (const href of topRoutes) {
        if (!prefetchedRoutesRef.current.has(href)) {
          prefetchedRoutesRef.current.add(href);
          router.prefetch(href);
        }
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [entries, router]);

  function prefetchRoute(href: string) {
    if (!prefetchedRoutesRef.current.has(href)) {
      prefetchedRoutesRef.current.add(href);
      router.prefetch(href);
    }
  }

  function stashPendingNote(entry: TextEntry, views: number) {
    try {
      const payload: PendingNotePayload = {
        id: entry.id,
        title: entry.title,
        content: entry.content,
        characterCount: entry.characterCount,
        createdAt: entry.createdAt,
        views
      };
      window.sessionStorage.setItem(
        PENDING_NOTE_STORAGE_KEY,
        JSON.stringify(payload)
      );
    } catch {
      // Ignore storage errors
    }
  }

  async function copyText(entry: TextEntry) {
    setCopyError("");
    const ok = await copyToClipboard(entry.content);
    if (ok) {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      setCopiedId(entry.id);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1600);
    } else {
      setCopyError("Could not access clipboard. Tap the eye icon to copy manually.");
    }
  }

  return (
    <section className="shelf-section">
      <div className="section-title">
        <div>
          <p className="kicker">Notes</p>
          <h3>Text Shelf</h3>
        </div>
        <span className="muted" aria-live="polite">
          {filtered.length} saved
        </span>
      </div>

      <div className="shelf-toolbar">
        <label className="search-field">
          <SearchIcon />
          <span className="sr-only">Search text</span>
          <input
            onChange={(event) => {
              setQuery(event.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            placeholder="Type a headline or phrase"
            type="search"
            value={query}
          />
        </label>
        <select
          aria-label="Sort text entries"
          className="sort-select"
          onChange={(event) => setSortOrder(event.target.value as SortOrder)}
          value={sortOrder}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="views">Most viewed</option>
          <option value="longest">Longest first</option>
        </select>
      </div>

      {copyError ? (
        <p className="toast error shelf-error-toast" role="alert">
          {copyError}
        </p>
      ) : null}

      <div className="pdf-list">
        {visibleEntries.length === 0 ? (
          <div className="empty">
            <TextIcon className="empty-icon" />
            <strong>
              {entries.length === 0 ? "No text entries yet" : "No matches found"}
            </strong>
            <span>
              {entries.length === 0
                ? "Saved text will appear here with a readable preview."
                : "Try another headline or phrase."}
            </span>
          </div>
        ) : (
          <MotionList>
            {visibleEntries.map((entry) => {
              const analytics = analyticsById[entry.id] ?? {
                totalViews: 0,
                uniqueViews: 0,
                lastViewed: null
              };
              const isCopied = copiedId === entry.id;
              const href = `/texts/${entry.id}`;

              return (
                <MotionCard className="card content-card" key={entry.id}>
                  <div className="resource-icon text-icon">
                    <TextIcon />
                  </div>
                  <div className="card-copy">
                    <h4>
                      <Link
                        className="card-title-link"
                        href={href}
                        onClick={() => stashPendingNote(entry, analytics.totalViews)}
                        onFocus={() => prefetchRoute(href)}
                        onMouseEnter={() => prefetchRoute(href)}
                        onTouchStart={() => {
                          prefetchRoute(href);
                          stashPendingNote(entry, analytics.totalViews);
                        }}
                        prefetch={false}
                      >
                        {entry.title}
                      </Link>
                    </h4>
                    <Link
                      className="card-preview-link"
                      href={href}
                      onClick={() => stashPendingNote(entry, analytics.totalViews)}
                      onFocus={() => prefetchRoute(href)}
                      onMouseEnter={() => prefetchRoute(href)}
                      onTouchStart={() => {
                        prefetchRoute(href);
                        stashPendingNote(entry, analytics.totalViews);
                      }}
                      prefetch={false}
                    >
                      <p>
                        {entry.contentPreview}
                        {entry.characterCount > entry.contentPreview.length ? "..." : ""}
                      </p>
                    </Link>
                    <div className="public-meta-row">
                      <span>{entry.characterCount.toLocaleString()} chars</span>
                      <span aria-hidden="true">•</span>
                      <span>
                        <EyeIcon /> {analytics.totalViews} views
                      </span>
                      <span aria-hidden="true">•</span>
                      <span>Saved {formatShortDate(entry.createdAt)}</span>
                    </div>
                  </div>
                  <div className="card-actions">
                    <MotionPress>
                      <Link
                        aria-label="Read full text"
                        className="icon-btn primary"
                        href={href}
                        onClick={() => stashPendingNote(entry, analytics.totalViews)}
                        onFocus={() => prefetchRoute(href)}
                        onMouseEnter={() => prefetchRoute(href)}
                        onTouchStart={() => {
                          prefetchRoute(href);
                          stashPendingNote(entry, analytics.totalViews);
                        }}
                        prefetch={false}
                        title="Read full text"
                      >
                        <EyeIcon />
                      </Link>
                    </MotionPress>
                    <MotionPress>
                      <button
                        className={isCopied ? "btn compact copied" : "btn compact"}
                        onClick={() => copyText(entry)}
                        title={isCopied ? "Copied" : "Copy text"}
                        type="button"
                      >
                        {isCopied ? <CheckIcon /> : <CopyIcon />}
                        <span>{isCopied ? "Copied" : "Copy"}</span>
                      </button>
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
