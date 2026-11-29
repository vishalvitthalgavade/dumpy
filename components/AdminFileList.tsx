"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DeleteButton } from "@/components/DeleteButton";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  EyeIcon,
  FileIcon,
  SearchIcon,
  TextIcon
} from "@/components/Icons";
import type { ContentAnalytics } from "@/lib/analytics";
import { copyToClipboard } from "@/lib/clipboard";
import type { StoredFile } from "@/lib/db";
import { formatBytes, formatDate } from "@/lib/format";
import { isTextFile } from "@/lib/text-files";

type AdminFileSort = "newest" | "oldest" | "views" | "largest";

const PAGE_SIZE = 30;

function fileKind(name: string) {
  const ext = name.split(".").pop()?.toUpperCase() || "FILE";
  return ext.length > 5 ? "FILE" : ext;
}

export function AdminFileList({
  analyticsById,
  onDelete,
  deletingIds,
  deleteError,
  files
}: {
  analyticsById: Record<string, ContentAnalytics>;
  onDelete: (id: string) => void;
  deletingIds?: Set<string>;
  deleteError?: string;
  files: StoredFile[];
}) {
  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<AdminFileSort>("newest");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    if (!copiedId) return;
    const timer = window.setTimeout(() => setCopiedId(null), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedId]);

  const filtered = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    const matches = !cleanQuery
      ? files
      : files.filter((file) =>
          `${file.title} ${file.fileName}`.toLowerCase().includes(cleanQuery)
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
    } else if (sortOrder === "largest") {
      sorted.sort((a, b) => b.sizeBytes - a.sizeBytes);
    } else {
      sorted.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
    return sorted;
  }, [files, query, sortOrder, analyticsById]);

  const visibleFiles = filtered.slice(0, visibleLimit);
  const hasMore = filtered.length > visibleLimit;

  async function handleCopyLink(file: StoredFile) {
    const path = isTextFile(file.fileName, file.mimeType)
      ? `/files/${file.id}`
      : `/api/files/${file.id}`;
    const ok = await copyToClipboard(`${window.location.origin}${path}`);
    if (ok) {
      setCopiedId(file.id);
    }
  }

  return (
    <section className="management-section" id="admin-files">
      <div className="section-title">
        <div>
          <p className="kicker">File vault</p>
          <h3>Manage Files</h3>
        </div>
        <span className="count-badge">{files.length} stored</span>
      </div>

      {deleteError ? (
        <p className="toast error shelf-error-toast" role="alert">
          {deleteError}
        </p>
      ) : null}

      {files.length > 0 ? (
        <div className="shelf-toolbar">
          <label className="search-field">
            <SearchIcon />
            <span className="sr-only">Search files</span>
            <input
              onChange={(event) => {
                setQuery(event.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Filter by title or filename"
              type="search"
              value={query}
            />
          </label>
          <select
            aria-label="Sort stored files"
            className="sort-select"
            onChange={(event) => setSortOrder(event.target.value as AdminFileSort)}
            value={sortOrder}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="views">Most viewed</option>
            <option value="largest">Largest first</option>
          </select>
        </div>
      ) : null}

      <div className="pdf-list">
        {visibleFiles.length ? (
          visibleFiles.map((file) => {
            const textReadable = isTextFile(file.fileName, file.mimeType);
            const busy = deletingIds?.has(file.id) ?? false;
            return (
              <article className="card content-card admin-card" key={file.id}>
                <div className="resource-icon file-type-icon">
                  <strong>{fileKind(file.fileName)}</strong>
                </div>
                <div className="card-copy">
                  <h4>{file.title}</h4>
                  <p>{file.fileName}</p>
                  <div className="meta-row">
                    <span>{formatBytes(file.sizeBytes)}</span>
                    <span>Uploaded {formatDate(file.createdAt)}</span>
                    <span>
                      <EyeIcon /> {analyticsById[file.id]?.totalViews ?? 0} views
                      {" · "}
                      {analyticsById[file.id]?.uniqueViews ?? 0} unique
                    </span>
                  </div>
                </div>
                <div className="card-actions admin-card-actions">
                  {textReadable ? (
                    <Link
                      aria-label="Read text file"
                      className="icon-btn primary"
                      href={`/files/${file.id}`}
                      prefetch={false}
                      title="Read text file"
                    >
                      <TextIcon />
                    </Link>
                  ) : (
                    <a
                      aria-label="Open file"
                      className="icon-btn primary"
                      href={`/api/files/${file.id}`}
                      title="Open file"
                    >
                      <EyeIcon />
                    </a>
                  )}
                  <button
                    aria-label={copiedId === file.id ? "Link copied" : "Copy link"}
                    className={copiedId === file.id ? "icon-btn copied" : "icon-btn"}
                    onClick={() => handleCopyLink(file)}
                    title={copiedId === file.id ? "Copied!" : "Copy link"}
                    type="button"
                  >
                    {copiedId === file.id ? <CheckIcon /> : <CopyIcon />}
                  </button>
                  <Link
                    aria-label="Edit file"
                    className="icon-btn"
                    href={`/admin/files/${file.id}/edit`}
                    prefetch={false}
                    title="Edit file"
                  >
                    <EditIcon />
                  </Link>
                  <a
                    aria-label="Download file"
                    className="btn compact"
                    href={`/api/files/${file.id}?download=1`}
                    title="Download file"
                  >
                    <DownloadIcon />
                    <span className="hide-xs-label">Download</span>
                  </a>
                  <DeleteButton
                    busy={busy}
                    label="file"
                    onConfirm={() => onDelete(file.id)}
                  />
                </div>
              </article>
            );
          })
        ) : (
          <div className="empty">
            <FileIcon className="empty-icon" />
            <strong>
              {files.length === 0 ? "No files stored yet" : "No matches found"}
            </strong>
            <span>
              {files.length === 0
                ? "Your uploaded files will appear here."
                : "Try a different title or filename."}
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
