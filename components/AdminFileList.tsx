"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { FilePreviewModal } from "@/components/FilePreviewModal";
import {
  DownloadIcon,
  EditIcon,
  EyeIcon,
  FileIcon,
  GripIcon,
  TrashIcon,
  UserIcon
} from "@/components/Icons";
import { useToast } from "@/components/ToastProvider";
import type { ContentAnalytics } from "@/lib/analytics";
import { downloadTextAsFile } from "@/lib/clipboard";
import type { StoredFile } from "@/lib/db";
import { formatBytes, formatDate } from "@/lib/format";
import { getFileExtension } from "@/lib/text-files";
import { useDragReorder } from "@/lib/use-drag-reorder";

type FileSort =
  | "custom"
  | "newest"
  | "oldest"
  | "largest"
  | "views"
  | "downloads"
  | "title";

const EMPTY_STATS: ContentAnalytics = {
  totalViews: 0,
  uniqueViews: 0,
  downloads: 0,
  copies: 0,
  lastViewed: null
};

export function AdminFileList({
  files,
  analytics,
  canReorder = false,
  canBulkDelete = false,
  onDeleted,
  onBulkDeleted,
  onReordered
}: {
  files: StoredFile[];
  analytics: Record<string, ContentAnalytics>;
  canReorder?: boolean;
  canBulkDelete?: boolean;
  onDeleted: (id: string) => void;
  onBulkDeleted: (ids: string[]) => void;
  onReordered?: (reordered: StoredFile[]) => void;
}) {
  const { toast } = useToast();
  const [sortBy, setSortBy] = useState<FileSort>("custom");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<
    { type: "single"; file: StoredFile } | { type: "bulk"; ids: string[] } | null
  >(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [previewFile, setPreviewFile] = useState<StoredFile | null>(null);

  const sortedFiles = useMemo(() => {
    if (sortBy === "custom") {
      return files;
    }
    return [...files].sort((a, b) => {
      if (sortBy === "oldest") return a.createdAt.localeCompare(b.createdAt);
      if (sortBy === "largest") return b.sizeBytes - a.sizeBytes;
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "downloads") {
        const da = Math.max(a.downloadCount, analytics[a.id]?.downloads ?? 0);
        const db = Math.max(b.downloadCount, analytics[b.id]?.downloads ?? 0);
        return db - da;
      }
      if (sortBy === "views") {
        return (
          (analytics[b.id]?.totalViews ?? 0) -
          (analytics[a.id]?.totalViews ?? 0)
        );
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [analytics, files, sortBy]);

  const reorderEnabled = canReorder && sortBy === "custom" && sortedFiles.length > 1;

  async function commitReorder(nextOrder: StoredFile[]) {
    onReordered?.(nextOrder);
    try {
      const res = await fetch("/api/admin/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "files",
          ids: nextOrder.map((f) => f.id)
        })
      });
      if (!res.ok) {
        throw new Error("Could not save new file order.");
      }
      toast("File order updated on public shelf.", "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not save file order.",
        "error"
      );
    }
  }

  const {
    displayItems: visible,
    draggingId,
    registerCard,
    startDrag
  } = useDragReorder({
    items: sortedFiles,
    enabled: reorderEnabled,
    onCommitOrder: commitReorder
  });

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    visible.length > 0 && visible.every((file) => selectedSet.has(file.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      const visibleIds = new Set(visible.map((f) => f.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...visible.map((f) => f.id)]);
      setSelectedIds(Array.from(merged));
    }
  }

  async function executeSingleDelete(file: StoredFile) {
    setDeletingId(file.id);
    try {
      const response = await fetch(`/api/files/${file.id}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(payload?.error || "Could not delete file.");
      }
      setConfirmTarget(null);
      setSelectedIds((prev) => prev.filter((id) => id !== file.id));
      onDeleted(file.id);
      toast(`Deleted "${file.title}".`, "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not delete file.",
        "error"
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function executeBulkDelete(ids: string[]) {
    setBulkBusy(true);
    try {
      const response = await fetch("/api/files/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", ids })
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(payload?.error || "Bulk delete failed.");
      }
      setConfirmTarget(null);
      setSelectedIds([]);
      onBulkDeleted(ids);
      toast(`Deleted ${ids.length} files.`, "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Bulk delete failed.",
        "error"
      );
    } finally {
      setBulkBusy(false);
    }
  }

  function handleExportSelected(format: "csv" | "json") {
    const picked = files.filter((f) => selectedSet.has(f.id));
    const list = picked.length > 0 ? picked : visible;
    if (format === "json") {
      downloadTextAsFile(
        "dumpyard-files.json",
        JSON.stringify(list, null, 2),
        "application/json;charset=utf-8"
      );
      toast(`Exported ${list.length} files as JSON.`, "info");
      return;
    }

    const escapeCsv = (val: string | number) =>
      `"${String(val).replace(/"/g, '""')}"`;
    const header = [
      "id",
      "title",
      "fileName",
      "sizeBytes",
      "downloads",
      "views",
      "createdAt"
    ].join(",");
    const rows = list.map((f) =>
      [
        escapeCsv(f.id),
        escapeCsv(f.title),
        escapeCsv(f.fileName),
        f.sizeBytes,
        Math.max(f.downloadCount, analytics[f.id]?.downloads ?? 0),
        analytics[f.id]?.totalViews ?? 0,
        escapeCsv(f.createdAt)
      ].join(",")
    );
    downloadTextAsFile(
      "dumpyard-files.csv",
      [header, ...rows].join("\n"),
      "text/csv;charset=utf-8"
    );
    toast(`Exported ${list.length} files as CSV.`, "info");
  }

  return (
    <div className="manage-block">
      <div className="filter-bar">
        <select
          aria-label="Sort files"
          className="input compact-select"
          onChange={(event) => setSortBy(event.target.value as FileSort)}
          value={sortBy}
        >
          <option value="custom">Featured order</option>
          <option value="newest">Newest</option>
          <option value="downloads">Most downloaded</option>
          <option value="views">Most viewed</option>
          <option value="largest">Largest size</option>
          <option value="oldest">Oldest</option>
          <option value="title">Title A-Z</option>
        </select>

        {canBulkDelete ? (
          <button
            className="btn compact"
            onClick={() => handleExportSelected("csv")}
            type="button"
          >
            Export CSV
          </button>
        ) : null}

        {reorderEnabled ? (
          <span className="reorder-hint">
            Hold grip handle &amp; drag to shuffle public shelf order
          </span>
        ) : null}
      </div>

      {canBulkDelete && visible.length > 0 ? (
        <div className="bulk-select-strip">
          <label className="checkbox-label">
            <input
              checked={allVisibleSelected}
              onChange={toggleSelectAllVisible}
              type="checkbox"
            />
            <span>Select all visible ({visible.length})</span>
          </label>
          {selectedIds.length > 0 ? (
            <div className="bulk-bar">
              <strong>{selectedIds.length} selected</strong>
              <button
                className="btn compact"
                disabled={bulkBusy}
                onClick={() => handleExportSelected("json")}
                type="button"
              >
                Export JSON
              </button>
              <button
                className="btn compact danger-btn"
                disabled={bulkBusy}
                onClick={() =>
                  setConfirmTarget({ type: "bulk", ids: selectedIds })
                }
                type="button"
              >
                <TrashIcon />
                Delete Selected
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {visible.length === 0 ? (
        <div className="empty-box">No files uploaded yet.</div>
      ) : (
        <div className="manage-list">
          {visible.map((file) => {
            const stats = analytics[file.id] ?? EMPTY_STATS;
            const downloads = Math.max(file.downloadCount, stats.downloads);
            const ext = getFileExtension(file.fileName).toUpperCase() || "FILE";
            const checked = selectedSet.has(file.id);
            const isDragging = draggingId === file.id;

            return (
              <article
                className={`manage-card ${checked ? "selected" : ""} ${isDragging ? "is-dragging" : ""}`}
                key={file.id}
                ref={registerCard(file.id)}
              >
                <div className="manage-info">
                  <div className="manage-title-row">
                    {reorderEnabled ? (
                      <button
                        aria-label={`Hold and drag to reorder ${file.title}`}
                        className="drag-grip"
                        onPointerDown={(event) => startDrag(file.id, event)}
                        title="Hold & drag to reorder"
                        type="button"
                      >
                        <GripIcon />
                      </button>
                    ) : null}
                    {canBulkDelete ? (
                      <input
                        aria-label={`Select ${file.title}`}
                        checked={checked}
                        className="manage-checkbox"
                        onChange={() => toggleSelect(file.id)}
                        type="checkbox"
                      />
                    ) : null}
                    <div className="resource-icon file-type-icon small">
                      <FileIcon />
                    </div>
                    <h3>{file.title}</h3>
                    <span className="type-pill">{ext}</span>
                  </div>

                  <div className="meta-row">
                    <span>{file.fileName}</span>
                    <span>{formatBytes(file.sizeBytes)}</span>
                    <span>{formatDate(file.createdAt)}</span>
                    <span>
                      <EyeIcon /> {stats.totalViews} views
                    </span>
                    <span>
                      <DownloadIcon /> {downloads} downloads
                    </span>
                    <span>
                      <UserIcon /> {stats.uniqueViews} unique
                    </span>
                  </div>
                </div>

                <div className="manage-actions">
                  <button
                    className="btn compact"
                    onClick={() => setPreviewFile(file)}
                    type="button"
                  >
                    <EyeIcon />
                    Preview
                  </button>
                  <Link
                    className="btn compact"
                    href={`/admin/files/${file.id}/edit`}
                    onClick={() => {
                      try {
                        window.sessionStorage.setItem(
                          "dumpyard_admin_scroll",
                          String(window.scrollY)
                        );
                        window.sessionStorage.setItem(
                          "dumpyard_admin_restore",
                          "1"
                        );
                      } catch {
                        // ignore storage errors
                      }
                    }}
                  >
                    <EditIcon />
                    Edit
                  </Link>
                  <a
                    aria-label={`Download ${file.title}`}
                    className="icon-btn"
                    href={`/api/files/${file.id}?download=1`}
                  >
                    <DownloadIcon />
                  </a>
                  <button
                    aria-label={`Delete ${file.title}`}
                    className="icon-btn danger"
                    disabled={deletingId === file.id}
                    onClick={() => setConfirmTarget({ type: "single", file })}
                    type="button"
                  >
                    <TrashIcon />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {confirmTarget ? (
        <ConfirmModal
          busy={Boolean(deletingId) || bulkBusy}
          confirmLabel={
            confirmTarget.type === "bulk"
              ? `Delete ${confirmTarget.ids.length} files`
              : "Delete file"
          }
          danger
          description={
            confirmTarget.type === "bulk"
              ? `Permanently delete ${confirmTarget.ids.length} selected files from storage and analytics links? This cannot be undone.`
              : `Permanently delete "${confirmTarget.file.title}" (${confirmTarget.file.fileName})? This cannot be undone.`
          }
          onCancel={() => setConfirmTarget(null)}
          onConfirm={() => {
            if (confirmTarget.type === "single") {
              executeSingleDelete(confirmTarget.file);
            } else {
              executeBulkDelete(confirmTarget.ids);
            }
          }}
          open
          title={
            confirmTarget.type === "bulk"
              ? "Delete selected files?"
              : "Delete file?"
          }
        />
      ) : null}

      {previewFile ? (
        <FilePreviewModal
          file={previewFile}
          onClose={() => setPreviewFile(null)}
        />
      ) : null}
    </div>
  );
}
