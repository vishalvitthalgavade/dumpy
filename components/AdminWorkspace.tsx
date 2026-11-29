"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminFileList } from "@/components/AdminFileList";
import { AdminTextComposer } from "@/components/AdminTextComposer";
import { AdminTextList } from "@/components/AdminTextList";
import { FileUploader } from "@/components/FileUploader";
import type { AnalyticsSummary, ContentAnalytics } from "@/lib/analytics";
import type { StoredFile, TextEntry } from "@/lib/db";
import { formatBytes } from "@/lib/format";

type LiveAnalyticsPayload = {
  summary: AnalyticsSummary;
  fileAnalytics: Record<string, ContentAnalytics>;
  textAnalytics: Record<string, ContentAnalytics>;
};

export function AdminWorkspace({
  initialFiles,
  initialTexts,
  summary,
  fileAnalytics,
  textAnalytics,
  storageReady
}: {
  initialFiles: StoredFile[];
  initialTexts: TextEntry[];
  summary: AnalyticsSummary;
  fileAnalytics: Record<string, ContentAnalytics>;
  textAnalytics: Record<string, ContentAnalytics>;
  storageReady: boolean;
}) {
  const router = useRouter();
  const [addedFiles, setAddedFiles] = useState<StoredFile[]>([]);
  const [deletedFileIds, setDeletedFileIds] = useState<Set<string>>(
    () => new Set()
  );
  const [deletingFileIds, setDeletingFileIds] = useState<Set<string>>(
    () => new Set()
  );
  const [fileDeleteError, setFileDeleteError] = useState("");

  const [addedTexts, setAddedTexts] = useState<TextEntry[]>([]);
  const [deletedTextIds, setDeletedTextIds] = useState<Set<string>>(
    () => new Set()
  );
  const [deletingTextIds, setDeletingTextIds] = useState<Set<string>>(
    () => new Set()
  );
  const [textDeleteError, setTextDeleteError] = useState("");

  const [liveAnalytics, setLiveAnalytics] = useState<LiveAnalyticsPayload | null>(
    null
  );
  const [refreshingStats, setRefreshingStats] = useState(false);

  const refreshLiveAnalytics = useCallback(async () => {
    setRefreshingStats(true);
    try {
      const response = await fetch("/api/analytics/overview?live=1", {
        cache: "no-store"
      });
      if (!response.ok) return;
      const data = (await response.json()) as LiveAnalyticsPayload;
      if (data?.summary) {
        setLiveAnalytics(data);
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setRefreshingStats(false);
    }
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshLiveAnalytics();
      }
    }, 15000);

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        void refreshLiveAnalytics();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshLiveAnalytics]);

  const activeSummary = liveAnalytics?.summary ?? summary;
  const activeFileAnalytics = liveAnalytics?.fileAnalytics ?? fileAnalytics;
  const activeTextAnalytics = liveAnalytics?.textAnalytics ?? textAnalytics;

  const files = useMemo(() => {
    const initialIds = new Set(initialFiles.map((file) => file.id));
    const pendingNew = addedFiles.filter((file) => !initialIds.has(file.id));
    return [...pendingNew, ...initialFiles].filter(
      (file) => !deletedFileIds.has(file.id)
    );
  }, [addedFiles, initialFiles, deletedFileIds]);

  const texts = useMemo(() => {
    const initialIds = new Set(initialTexts.map((entry) => entry.id));
    const pendingNew = addedTexts.filter((entry) => !initialIds.has(entry.id));
    return [...pendingNew, ...initialTexts].filter(
      (entry) => !deletedTextIds.has(entry.id)
    );
  }, [addedTexts, initialTexts, deletedTextIds]);

  const liveStorageBytes = useMemo(
    () => files.reduce((sum, file) => sum + file.sizeBytes, 0),
    [files]
  );

  const topFiles = useMemo(() => {
    return [...files]
      .sort(
        (a, b) =>
          (activeFileAnalytics[b.id]?.totalViews ?? 0) -
          (activeFileAnalytics[a.id]?.totalViews ?? 0)
      )
      .slice(0, 5);
  }, [files, activeFileAnalytics]);

  const topTexts = useMemo(() => {
    return [...texts]
      .sort(
        (a, b) =>
          (activeTextAnalytics[b.id]?.totalViews ?? 0) -
          (activeTextAnalytics[a.id]?.totalViews ?? 0)
      )
      .slice(0, 5);
  }, [texts, activeTextAnalytics]);

  async function handleDeleteFile(id: string) {
    setFileDeleteError("");
    setDeletedFileIds((prev) => new Set(prev).add(id));
    setDeletingFileIds((prev) => new Set(prev).add(id));

    try {
      const response = await fetch(`/api/files/${id}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error || "Could not delete file.");
      }
      router.refresh();
    } catch (error) {
      setDeletedFileIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setFileDeleteError(
        error instanceof Error ? error.message : "Could not delete file."
      );
    } finally {
      setDeletingFileIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function handleDeleteText(id: string) {
    setTextDeleteError("");
    setDeletedTextIds((prev) => new Set(prev).add(id));
    setDeletingTextIds((prev) => new Set(prev).add(id));

    try {
      const response = await fetch(`/api/texts/${id}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error || "Could not delete note.");
      }
      router.refresh();
    } catch (error) {
      setDeletedTextIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setTextDeleteError(
        error instanceof Error ? error.message : "Could not delete note."
      );
    } finally {
      setDeletingTextIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <>
      <section className="admin-hero">
        <div>
          <p className="kicker">Control room</p>
          <h2>Manage your shelf</h2>
          <p className="muted">
            Upload files, publish text notes, and track live visitor activity.
          </p>
        </div>
        <div className="admin-hero-badge">
          <strong>{formatBytes(liveStorageBytes)}</strong>
          <span>File storage used</span>
        </div>
      </section>

      <section className="analytics-section" aria-label="Traffic overview">
        <div className="analytics-header">
          <span className="live-indicator">
            <span className="live-dot" aria-hidden="true" />
            Live analytics
          </span>
          <button
            className="btn compact ghost"
            disabled={refreshingStats}
            onClick={() => void refreshLiveAnalytics()}
            type="button"
          >
            {refreshingStats ? "Refreshing…" : "Refresh stats"}
          </button>
        </div>
        <div className="analytics-grid">
          {(
            [
              ["Visitors", activeSummary.totalVisitors],
              ["Today", activeSummary.todayVisitors],
              ["Active now", activeSummary.activeVisitors],
              ["Content views", activeSummary.uniqueContentViews],
              ["Page views", activeSummary.pageViews]
            ] as const
          ).map(([label, value], index) => (
            <div
              className={`stat-card ${index === 4 ? "stat-card-span-mobile" : ""}`}
              key={label}
            >
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      </section>

      <nav className="quick-jump-bar admin-jump-bar" aria-label="Admin sections">
        <a className="jump-pill" href="#admin-upload">
          Upload file
        </a>
        <a className="jump-pill" href="#admin-compose">
          New note
        </a>
        <a className="jump-pill" href="#admin-files">
          Files ({files.length})
        </a>
        <a className="jump-pill" href="#admin-texts">
          Notes ({texts.length})
        </a>
        <a className="jump-pill" href="#admin-insights">
          Top viewed
        </a>
      </nav>

      <div className="admin-grid admin-compose">
        <section className="panel upload-panel" id="admin-upload">
          <div className="panel-heading">
            <div>
              <p className="kicker">Upload</p>
              <h3>Add a file</h3>
            </div>
          </div>
          <FileUploader
            onUploaded={(file) => setAddedFiles((prev) => [file, ...prev])}
            storageReady={storageReady}
          />
        </section>

        <section className="panel" id="admin-compose">
          <div className="panel-heading">
            <div>
              <p className="kicker">Compose</p>
              <h3>Save a text note</h3>
            </div>
          </div>
          <AdminTextComposer
            onCreated={(entry) => setAddedTexts((prev) => [entry, ...prev])}
          />
        </section>
      </div>

      <AdminFileList
        analyticsById={activeFileAnalytics}
        deleteError={fileDeleteError}
        deletingIds={deletingFileIds}
        files={files}
        onDelete={handleDeleteFile}
      />

      <AdminTextList
        analyticsById={activeTextAnalytics}
        deleteError={textDeleteError}
        deletingIds={deletingTextIds}
        entries={texts}
        onDelete={handleDeleteText}
      />

      <section className="management-section" id="admin-insights">
        <div className="section-title">
          <div>
            <p className="kicker">Insights</p>
            <h3>Top Viewed Content</h3>
          </div>
        </div>
        <div className="admin-grid">
          <div className="panel">
            <div className="panel-heading">
              <div>
                <p className="kicker">Files</p>
                <h3>Most viewed files</h3>
              </div>
            </div>
            {topFiles.length === 0 ? (
              <p className="muted">No files uploaded yet.</p>
            ) : (
              <ul className="insights-list">
                {topFiles.map((item) => (
                  <li className="insights-row" key={item.id}>
                    <Link
                      className="insights-title"
                      href={`/admin/files/${item.id}/edit`}
                      prefetch={false}
                    >
                      {item.title}
                    </Link>
                    <span className="count-badge">
                      {activeFileAnalytics[item.id]?.totalViews ?? 0} views
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel">
            <div className="panel-heading">
              <div>
                <p className="kicker">Notes</p>
                <h3>Most viewed notes</h3>
              </div>
            </div>
            {topTexts.length === 0 ? (
              <p className="muted">No notes saved yet.</p>
            ) : (
              <ul className="insights-list">
                {topTexts.map((item) => (
                  <li className="insights-row" key={item.id}>
                    <Link
                      className="insights-title"
                      href={`/admin/texts/${item.id}/edit`}
                      prefetch={false}
                    >
                      {item.title}
                    </Link>
                    <span className="count-badge">
                      {activeTextAnalytics[item.id]?.totalViews ?? 0} views
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
