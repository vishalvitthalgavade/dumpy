"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  EditIcon,
  EyeIcon,
  SearchIcon,
  TextIcon
} from "@/components/Icons";
import { DeleteButton } from "@/components/DeleteButton";
import type { ContentAnalytics } from "@/lib/analytics";
import { copyToClipboard } from "@/lib/clipboard";
import type { TextEntry } from "@/lib/db";
import { formatDate } from "@/lib/format";

type AdminTextSort = "newest" | "oldest" | "views" | "longest";

const PAGE_SIZE = 30;

export function AdminTextList({
  analyticsById,
  deleteAction,
  entries
}: {
  analyticsById: Record<string, ContentAnalytics>;
  deleteAction: (formData: FormData) => void;
  entries: TextEntry[];
}) {
  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<AdminTextSort>("newest");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const filtered = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    const matches = !cleanQuery
      ? entries
      : entries.filter((entry) =>
          `${entry.title} ${entry.contentPreview}`.toLowerCase().includes(cleanQuery)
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

  async function handleCopyText(entry: TextEntry) {
    const ok = await copyToClipboard(entry.content);
    if (ok) {
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    }
  }

  return (
    <section className="management-section" id="admin-texts">
      <div className="section-title">
        <div>
          <p className="kicker">Content</p>
          <h3>Manage Texts</h3>
        </div>
        <span className="count-badge">{entries.length} saved</span>
      </div>

      {entries.length > 0 ? (
        <div className="shelf-toolbar">
          <label className="search-field">
            <SearchIcon />
            <span className="sr-only">Search text entries</span>
            <input
              onChange={(event) => {
                setQuery(event.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Filter by headline or content"
              type="search"
              value={query}
            />
          </label>
          <select
            aria-label="Sort text entries"
            className="sort-select"
            onChange={(event) => setSortOrder(event.target.value as AdminTextSort)}
            value={sortOrder}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="views">Most viewed</option>
            <option value="longest">Longest first</option>
          </select>
        </div>
      ) : null}

      <div className="pdf-list">
        {visibleEntries.length ? (
          visibleEntries.map((entry) => (
            <article className="card content-card admin-card" key={entry.id}>
              <div className="resource-icon text-icon">
                <TextIcon />
              </div>
              <div className="card-copy">
                <h4>{entry.title}</h4>
                <p>
                  {entry.contentPreview.slice(0, 110)}
                  {entry.characterCount > 110 ? "..." : ""}
                </p>
                <div className="meta-row">
                  <span>{entry.characterCount.toLocaleString()} chars</span>
                  <span>Saved {formatDate(entry.createdAt)}</span>
                  <span>
                    <EyeIcon /> {analyticsById[entry.id]?.totalViews ?? 0} views
                  </span>
                </div>
              </div>
              <div className="card-actions admin-card-actions">
                <Link
                  aria-label="View text"
                  className="icon-btn primary"
                  href={`/texts/${entry.id}`}
                  title="Read text"
                >
                  <EyeIcon />
                </Link>
                <button
                  aria-label={copiedId === entry.id ? "Text copied" : "Copy text"}
                  className={copiedId === entry.id ? "icon-btn copied" : "icon-btn"}
                  onClick={() => handleCopyText(entry)}
                  title={copiedId === entry.id ? "Copied!" : "Copy text"}
                  type="button"
                >
                  {copiedId === entry.id ? <CheckIcon /> : <CopyIcon />}
                </button>
                <Link
                  aria-label="Edit text"
                  className="icon-btn"
                  href={`/admin/texts/${entry.id}/edit`}
                  title="Edit text"
                >
                  <EditIcon />
                </Link>
                <form action={deleteAction}>
                  <input name="id" type="hidden" value={entry.id} />
                  <DeleteButton label="text" />
                </form>
              </div>
            </article>
          ))
        ) : (
          <div className="empty">
            <TextIcon className="empty-icon" />
            <strong>
              {entries.length === 0 ? "No text entries yet" : "No matches found"}
            </strong>
            <span>
              {entries.length === 0
                ? "Saved entries will appear here."
                : "Try another headline or phrase."}
            </span>
          </div>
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
