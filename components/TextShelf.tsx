"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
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

export function TextShelf({
  analyticsById = {},
  entries
}: {
  analyticsById?: Record<string, ContentAnalytics>;
  entries: TextEntry[];
}) {
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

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

  async function copyText(entry: TextEntry) {
    setCopyError("");
    const ok = await copyToClipboard(entry.content);
    if (ok) {
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } else {
      setCopyError("Could not access clipboard. Tap Read to copy manually.");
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

              return (
                <MotionCard className="card content-card" key={entry.id}>
                  <div className="resource-icon text-icon">
                    <TextIcon />
                  </div>
                  <div className="card-copy">
                    <h4>
                      <Link className="card-title-link" href={`/texts/${entry.id}`}>
                        {entry.title}
                      </Link>
                    </h4>
                    <Link className="card-preview-link" href={`/texts/${entry.id}`}>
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
                        className="btn compact primary"
                        href={`/texts/${entry.id}`}
                        title="Read full text"
                      >
                        <EyeIcon />
                        <span>Read</span>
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
