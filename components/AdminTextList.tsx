"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { CopyTextButton } from "@/components/CopyTextButton";
import {
  DownloadIcon,
  EditIcon,
  EyeIcon,
  GripIcon,
  TextIcon,
  TrashIcon,
  UserIcon
} from "@/components/Icons";
import { useToast } from "@/components/ToastProvider";
import type { ContentAnalytics } from "@/lib/analytics";
import { downloadTextAsFile } from "@/lib/clipboard";
import type { NoteStatus, TextEntry } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { countWordsAndLines } from "@/lib/text-files";
import { useDragReorder } from "@/lib/use-drag-reorder";

type NoteSort =
  | "custom"
  | "newest"
  | "oldest"
  | "views"
  | "copies"
  | "longest"
  | "title";

const EMPTY_STATS: ContentAnalytics = {
  totalViews: 0,
  uniqueViews: 0,
  downloads: 0,
  copies: 0,
  lastViewed: null
};

export function AdminTextList({
  texts,
  analytics,
  canReorder = false,
  onDeleted,
  onUpdated,
  onReordered
}: {
  texts: TextEntry[];
  analytics: Record<string, ContentAnalytics>;
  canReorder?: boolean;
  onDeleted: (id: string) => void;
  onUpdated: (entry: TextEntry) => void;
  onReordered?: (reordered: TextEntry[]) => void;
}) {
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<"all" | NoteStatus>("all");
  const [sortBy, setSortBy] = useState<NoteSort>("custom");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<TextEntry | null>(null);

  const sortedTexts = useMemo(() => {
    const filtered = texts.filter((entry) => {
      if (statusFilter !== "all" && entry.status !== statusFilter) return false;
      return true;
    });

    if (sortBy === "custom") {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      if (sortBy === "oldest") return a.createdAt.localeCompare(b.createdAt);
      if (sortBy === "longest") return b.content.length - a.content.length;
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "copies") {
        const ca = Math.max(a.copyCount, analytics[a.id]?.copies ?? 0);
        const cb = Math.max(b.copyCount, analytics[b.id]?.copies ?? 0);
        return cb - ca;
      }
      if (sortBy === "views") {
        return (
          (analytics[b.id]?.totalViews ?? 0) -
          (analytics[a.id]?.totalViews ?? 0)
        );
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [analytics, sortBy, statusFilter, texts]);

  const reorderEnabled =
    canReorder &&
    statusFilter === "all" &&
    sortBy === "custom" &&
    sortedTexts.length > 1;

  async function commitReorder(nextOrder: TextEntry[]) {
    onReordered?.(nextOrder);
    try {
      const res = await fetch("/api/admin/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "notes",
          ids: nextOrder.map((t) => t.id)
        })
      });
      if (!res.ok) {
        throw new Error("Could not save new note order.");
      }
      toast("Note order updated on public shelf.", "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not save note order.",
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
    items: sortedTexts,
    enabled: reorderEnabled,
    onCommitOrder: commitReorder
  });

  async function handleDeleteConfirm(entry: TextEntry) {
    setBusyId(entry.id);
    try {
      const response = await fetch(`/api/texts/${entry.id}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(payload?.error || "Could not delete note.");
      }
      setConfirmDelete(null);
      onDeleted(entry.id);
      toast(`Deleted note "${entry.title}".`, "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not delete note.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleStatus(entry: TextEntry) {
    const nextStatus: NoteStatus =
      entry.status === "draft" ? "published" : "draft";
    setBusyId(entry.id);
    try {
      const response = await fetch(`/api/texts/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: entry.title,
          description: entry.description,
          content: entry.content,
          category: entry.category,
          tags: entry.tags,
          status: nextStatus
        })
      });
      const payload = (await response.json().catch(() => null)) as {
        entry?: TextEntry;
        error?: string;
      } | null;
      if (!response.ok || !payload?.entry) {
        throw new Error(payload?.error || "Could not update status.");
      }
      onUpdated(payload.entry);
      toast(
        nextStatus === "published"
          ? `Published "${entry.title}".`
          : `Moved "${entry.title}" to drafts.`,
        "success"
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not update status.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  }

  function exportNoteTxt(entry: TextEntry) {
    const base =
      entry.title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/^-+|-+$/g, "") || "note";
    downloadTextAsFile(`${base}.txt`, entry.content);
    toast(`Exported "${entry.title}" as .txt.`, "info");
  }

  return (
    <div className="manage-block">
      <div className="filter-bar">
        <div className="segmented" role="tablist">
          {(["all", "published", "draft"] as const).map((status) => (
            <button
              aria-selected={statusFilter === status}
              className={`seg-btn ${statusFilter === status ? "active" : ""}`}
              key={status}
              onClick={() => setStatusFilter(status)}
              role="tab"
              type="button"
            >
              {status === "all"
                ? `All (${texts.length})`
                : status === "published"
                  ? `Published (${texts.filter((t) => t.status === "published").length})`
                  : `Drafts (${texts.filter((t) => t.status === "draft").length})`}
            </button>
          ))}
        </div>

        <select
          aria-label="Sort notes"
          className="input compact-select"
          onChange={(event) => setSortBy(event.target.value as NoteSort)}
          value={sortBy}
        >
          <option value="custom">Featured order</option>
          <option value="newest">Newest</option>
          <option value="views">Most viewed</option>
          <option value="copies">Most copied</option>
          <option value="longest">Longest</option>
          <option value="oldest">Oldest</option>
          <option value="title">Title A-Z</option>
        </select>

        {reorderEnabled ? (
          <span className="reorder-hint">
            Hold grip handle &amp; drag to shuffle public shelf order
          </span>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="empty-box">
          {texts.length === 0
            ? "No notes saved yet."
            : "No notes in this status filter."}
        </div>
      ) : (
        <div className="manage-list">
          {visible.map((entry) => {
            const stats = analytics[entry.id] ?? EMPTY_STATS;
            const copies = Math.max(entry.copyCount, stats.copies);
            const counts = countWordsAndLines(entry.content);
            const isDragging = draggingId === entry.id;

            return (
              <article
                className={`manage-card ${isDragging ? "is-dragging" : ""}`}
                key={entry.id}
                ref={registerCard(entry.id)}
              >
                <div className="manage-info">
                  <div className="manage-title-row">
                    {reorderEnabled ? (
                      <button
                        aria-label={`Hold and drag to reorder ${entry.title}`}
                        className="drag-grip"
                        onPointerDown={(event) => startDrag(entry.id, event)}
                        title="Hold & drag to reorder"
                        type="button"
                      >
                        <GripIcon />
                      </button>
                    ) : null}
                    <div className="resource-icon text-icon small">
                      <TextIcon />
                    </div>
                    <h3>{entry.title}</h3>
                    <span className={`status-badge status-${entry.status}`}>
                      {entry.status === "draft" ? "Draft" : "Published"}
                    </span>
                  </div>

                  <div className="meta-row">
                    <span>{formatDate(entry.createdAt)}</span>
                    <span>{counts.words.toLocaleString()} words</span>
                    <span>{counts.characters.toLocaleString()} chars</span>
                    <span>
                      <EyeIcon /> {stats.totalViews} views
                    </span>
                    <span>{copies} copies</span>
                    <span>
                      <UserIcon /> {stats.uniqueViews} unique
                    </span>
                  </div>
                </div>

                <div className="manage-actions">
                  <button
                    className="btn compact"
                    disabled={busyId === entry.id}
                    onClick={() => handleToggleStatus(entry)}
                    type="button"
                  >
                    {entry.status === "draft" ? "Publish" : "Unpublish"}
                  </button>
                  <Link className="btn compact" href={`/texts/${entry.id}`}>
                    <EyeIcon />
                    Read
                  </Link>
                  <Link
                    className="btn compact"
                    href={`/admin/texts/${entry.id}/edit`}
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
                  <button
                    aria-label={`Export ${entry.title} as .txt`}
                    className="icon-btn"
                    onClick={() => exportNoteTxt(entry)}
                    title="Export .txt"
                    type="button"
                  >
                    <DownloadIcon />
                  </button>
                  <CopyTextButton
                    className="icon-btn"
                    content={entry.content}
                    label={`Copy ${entry.title}`}
                    showLabel={false}
                  />
                  <button
                    aria-label={`Delete ${entry.title}`}
                    className="icon-btn danger"
                    disabled={busyId === entry.id}
                    onClick={() => setConfirmDelete(entry)}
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

      {confirmDelete ? (
        <ConfirmModal
          busy={busyId === confirmDelete.id}
          confirmLabel="Delete note"
          danger
          description={`Permanently delete "${confirmDelete.title}"? This action cannot be undone.`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => handleDeleteConfirm(confirmDelete)}
          open
          title="Delete note?"
        />
      ) : null}
    </div>
  );
}
