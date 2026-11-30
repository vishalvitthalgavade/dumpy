"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdminFileList } from "@/components/AdminFileList";
import { AdminTextComposer } from "@/components/AdminTextComposer";
import { AdminTextList } from "@/components/AdminTextList";
import { AnalyticsCharts } from "@/components/AnalyticsCharts";
import { ConfirmModal } from "@/components/ConfirmModal";
import { FileUploader } from "@/components/FileUploader";
import {
  ActivityIcon,
  DownloadIcon,
  EditIcon,
  EyeIcon,
  FileIcon,
  FolderIcon,
  MenuIcon,
  RefreshIcon,
  SettingsIcon,
  ShieldIcon,
  SparkIcon,
  TextIcon,
  TrashIcon,
  UserIcon,
  UsersIcon
} from "@/components/Icons";
import { useToast } from "@/components/ToastProvider";
import type {
  AnalyticsSummary,
  ContentAnalytics,
  RecentVisitorItem,
  TimeSeriesPoint,
  TopContentAnalytics
} from "@/lib/analytics";
import type { AdminRole } from "@/lib/auth";
import type {
  ActivityLogItem,
  SiteSettings,
  StoredFile,
  TextEntry
} from "@/lib/db";
import { formatBytes, formatDate, formatDateInTimeZone } from "@/lib/format";

const LIVE_POLL_MS = 5 * 1000;

export type AdminSection =
  | "visitors"
  | "notes"
  | "files"
  | "logs"
  | "storage"
  | "settings";

type LiveAnalyticsPayload = {
  summary: AnalyticsSummary;
  fileAnalytics: Record<string, ContentAnalytics>;
  textAnalytics: Record<string, ContentAnalytics>;
  recentVisitors?: RecentVisitorItem[];
};

const NAV_ITEMS: {
  id: AdminSection;
  label: string;
  renderIcon: () => React.ReactNode;
}[] = [
  { id: "notes", label: "Notes & Drafts", renderIcon: () => <TextIcon /> },
  { id: "files", label: "Files", renderIcon: () => <FileIcon /> },
  { id: "visitors", label: "Visitors", renderIcon: () => <UsersIcon /> },
  { id: "logs", label: "Activity Logs", renderIcon: () => <ActivityIcon /> },
  { id: "storage", label: "Storage", renderIcon: () => <SparkIcon /> },
  { id: "settings", label: "Settings", renderIcon: () => <SettingsIcon /> }
];

export function AdminWorkspace({
  role,
  initialSection = "notes",
  updatedNotice,
  initialFiles,
  initialTexts,
  initialLogs,
  initialRecentVisitors,
  initialSettings,
  initialTimeSeries,
  topFiles,
  topNotes,
  summary: initialSummary,
  fileAnalytics: initialFileAnalytics,
  textAnalytics: initialTextAnalytics,
  storageReady
}: {
  role: AdminRole;
  initialSection?: AdminSection;
  updatedNotice?: "note" | "file";
  initialFiles: StoredFile[];
  initialTexts: TextEntry[];
  initialLogs: ActivityLogItem[];
  initialRecentVisitors: RecentVisitorItem[];
  initialSettings: SiteSettings;
  initialTimeSeries: {
    points: TimeSeriesPoint[];
    totals: {
      visitors: number;
      views: number;
      downloads: number;
      copies: number;
    };
  };
  topFiles: TopContentAnalytics[];
  topNotes: TopContentAnalytics[];
  summary: AnalyticsSummary;
  fileAnalytics: Record<string, ContentAnalytics>;
  textAnalytics: Record<string, ContentAnalytics>;
  storageReady: boolean;
}) {
  const isSuper = role === "super";
  const router = useRouter();
  const { toast } = useToast();

  const visibleNavItems = useMemo(
    () =>
      isSuper
        ? NAV_ITEMS
        : NAV_ITEMS.filter((item) => item.id === "notes" || item.id === "files"),
    [isSuper]
  );

  const [section, setSection] = useState<AdminSection>(initialSection);
  const handledUpdateRef = useRef(false);

  useEffect(() => {
    try {
      const shouldRestore =
        window.sessionStorage.getItem("dumpyard_admin_restore") === "1";
      if (shouldRestore) {
        window.sessionStorage.removeItem("dumpyard_admin_restore");
        const raw = window.sessionStorage.getItem("dumpyard_admin_scroll");
        const y = raw ? Number(raw) : NaN;
        if (Number.isFinite(y) && y >= 0) {
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
          });
        }
      }
    } catch {
      // ignore storage errors
    }

    if (updatedNotice && !handledUpdateRef.current) {
      handledUpdateRef.current = true;
      toast(
        updatedNotice === "note"
          ? "Note updated successfully."
          : "File updated successfully.",
        "success"
      );
      window.history.replaceState(null, "", "/admin");
    }
  }, [toast, updatedNotice]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [files, setFiles] = useState<StoredFile[]>(initialFiles);
  const [texts, setTexts] = useState<TextEntry[]>(initialTexts);
  const [logs, setLogs] = useState<ActivityLogItem[]>(initialLogs);
  const [recentVisitors, setRecentVisitors] = useState<RecentVisitorItem[]>(
    initialRecentVisitors
  );
  const [settings, setSettings] = useState<SiteSettings>(initialSettings);

  const [summary, setSummary] = useState<AnalyticsSummary>(initialSummary);
  const [fileAnalytics, setFileAnalytics] =
    useState<Record<string, ContentAnalytics>>(initialFileAnalytics);
  const [textAnalytics, setTextAnalytics] =
    useState<Record<string, ContentAnalytics>>(initialTextAnalytics);

  // Visitor history state
  const [visitorBusyId, setVisitorBusyId] = useState<string | null>(null);
  const [visitorsClearing, setVisitorsClearing] = useState(false);
  const [confirmClearVisitors, setConfirmClearVisitors] = useState(false);

  // Logs state
  const [logActionFilter, setLogActionFilter] = useState("all");
  const [logsLoading, setLogsLoading] = useState(false);
  const [logBusyId, setLogBusyId] = useState<string | null>(null);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  // Settings form state
  const [siteTitle, setSiteTitle] = useState(initialSettings.siteTitle);
  const [siteTagline, setSiteTagline] = useState(initialSettings.siteTagline);
  const [heroEyebrow, setHeroEyebrow] = useState(initialSettings.heroEyebrow);
  const [heroHeading, setHeroHeading] = useState(initialSettings.heroHeading);
  const [heroDescription, setHeroDescription] = useState(
    initialSettings.heroDescription
  );
  const [adminDisplayName, setAdminDisplayName] = useState(
    initialSettings.adminDisplayName
  );
  const [adminEmail, setAdminEmail] = useState(initialSettings.adminEmail);
  const [maxUploadMb, setMaxUploadMb] = useState(
    String(initialSettings.maxUploadMb)
  );
  const [allowedExtText, setAllowedExtText] = useState(
    initialSettings.allowedExtensions.join(", ")
  );
  const [defaultTheme, setDefaultTheme] = useState<"dark" | "light">(
    initialSettings.defaultTheme
  );
  const [settingsSaving, setSettingsSaving] = useState(false);

  // Regular Admin password management (Advanced Admin only)
  const [newRegularPassword, setNewRegularPassword] = useState("");
  const [confirmRegularPassword, setConfirmRegularPassword] = useState("");
  const [regularPwSaving, setRegularPwSaving] = useState(false);

  useEffect(() => {
    if (!isSuper) return;
    let active = true;

    async function refreshLive() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/analytics/overview?live=1", {
          cache: "no-store"
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as LiveAnalyticsPayload;
        if (!active) return;
        setSummary(data.summary);
        setFileAnalytics(data.fileAnalytics);
        setTextAnalytics(data.textAnalytics);
        if (data.recentVisitors) {
          setRecentVisitors(data.recentVisitors);
        }
      } catch {
        // Ignore transient polling failures
      }
    }

    const interval = window.setInterval(refreshLive, LIVE_POLL_MS);
    window.addEventListener("focus", refreshLive);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshLive);
    };
  }, [isSuper]);

  const totalStorageBytes = useMemo(
    () => files.reduce((sum, f) => sum + Number(f.sizeBytes || 0), 0),
    [files]
  );

  const publishedCount = useMemo(
    () => texts.filter((t) => t.status === "published").length,
    [texts]
  );
  const draftCount = texts.length - publishedCount;

  const largestFiles = useMemo(
    () => [...files].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 10),
    [files]
  );

  const logActionTypes = useMemo(() => {
    const set = new Set<string>();
    for (const log of logs) set.add(log.action);
    return Array.from(set).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    if (logActionFilter === "all") return logs;
    return logs.filter((l) => l.action === logActionFilter);
  }, [logActionFilter, logs]);

  async function refreshLogs() {
    if (!isSuper) return;
    setLogsLoading(true);
    try {
      const res = await fetch("/api/admin/logs", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to reload logs.");
      const data = (await res.json()) as { logs: ActivityLogItem[] };
      setLogs(data.logs);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not load logs.",
        "error"
      );
    } finally {
      setLogsLoading(false);
    }
  }

  async function handleDeleteLog(id: string) {
    setLogBusyId(id);
    try {
      const res = await fetch("/api/admin/logs", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id })
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error || "Could not delete activity log.");
      }
      setLogs((prev) => prev.filter((item) => item.id !== id));
      toast("Activity log deleted from database.", "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not delete activity log.",
        "error"
      );
    } finally {
      setLogBusyId(null);
    }
  }

  async function handleClearAllLogs() {
    setLogsLoading(true);
    try {
      const res = await fetch("/api/admin/logs", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true })
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error || "Could not clear activity logs.");
      }
      setLogs([]);
      setConfirmClearLogs(false);
      toast("All activity logs cleared from database.", "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not clear activity logs.",
        "error"
      );
    } finally {
      setLogsLoading(false);
    }
  }

  async function refreshVisitorsNow(silent = false) {
    try {
      const res = await fetch("/api/analytics/overview?live=1", {
        cache: "no-store"
      });
      if (!res.ok) return;
      const data = (await res.json()) as LiveAnalyticsPayload;
      setSummary(data.summary);
      setFileAnalytics(data.fileAnalytics);
      setTextAnalytics(data.textAnalytics);
      if (data.recentVisitors) setRecentVisitors(data.recentVisitors);
      if (!silent) {
        toast("Visitor metrics refreshed.", "info");
      }
    } catch {
      if (!silent) {
        toast("Could not refresh metrics.", "error");
      }
    }
  }

  async function handleDeleteVisitor(id: string) {
    setVisitorBusyId(id);
    try {
      const res = await fetch("/api/admin/visitors", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id })
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error || "Could not delete visitor session.");
      }
      setRecentVisitors((prev) => prev.filter((item) => item.id !== id));
      toast("Visitor session deleted from database.", "success");
      refreshVisitorsNow(true);
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : "Could not delete visitor session.",
        "error"
      );
    } finally {
      setVisitorBusyId(null);
    }
  }

  async function handleClearAllVisitors() {
    setVisitorsClearing(true);
    try {
      const res = await fetch("/api/admin/visitors", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true })
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error || "Could not clear visitor history.");
      }
      setRecentVisitors([]);
      setConfirmClearVisitors(false);
      toast("All visitor history cleared from database.", "success");
      refreshVisitorsNow(true);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not clear visitor history.",
        "error"
      );
    } finally {
      setVisitorsClearing(false);
    }
  }

  async function handleSaveSettings(event: React.FormEvent) {
    event.preventDefault();
    setSettingsSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteTitle,
          siteTagline,
          heroEyebrow,
          heroHeading,
          heroDescription,
          adminDisplayName,
          adminEmail,
          maxUploadMb: Number(maxUploadMb) || 10,
          allowedExtensions: allowedExtText,
          defaultTheme
        })
      });
      const data = (await res.json().catch(() => null)) as {
        settings?: SiteSettings;
        error?: string;
      } | null;
      if (!res.ok || !data?.settings) {
        throw new Error(data?.error || "Could not save settings.");
      }
      setSettings(data.settings);
      setMaxUploadMb(String(data.settings.maxUploadMb));
      setAllowedExtText(data.settings.allowedExtensions.join(", "));
      toast("Workspace settings saved.", "success");
      refreshLogs();
      router.refresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not save settings.",
        "error"
      );
    } finally {
      setSettingsSaving(false);
    }
  }

  async function handleUpdateRegularPassword(event: React.FormEvent) {
    event.preventDefault();
    if (!isSuper) return;
    const trimmed = newRegularPassword.trim();
    if (trimmed.length < 4) {
      toast("Password must be at least 4 characters.", "error");
      return;
    }
    if (trimmed !== confirmRegularPassword.trim()) {
      toast("Passwords do not match.", "error");
      return;
    }

    setRegularPwSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regularPassword: trimmed })
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error || "Could not update regular admin password.");
      }
      setNewRegularPassword("");
      setConfirmRegularPassword("");
      toast(
        data?.message || "Regular admin password updated successfully.",
        "success"
      );
      refreshLogs();
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : "Could not update regular admin password.",
        "error"
      );
    } finally {
      setRegularPwSaving(false);
    }
  }

  function handleSelectSection(next: AdminSection) {
    if (!isSuper && next !== "notes" && next !== "files") return;
    setSection(next);
  }

  return (
    <div
      className={`admin-saas-layout ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
    >
      <aside
        aria-label="Admin dashboard navigation"
        className="admin-sidebar"
      >
        <div className="sidebar-head">
          <div className="sidebar-profile">
            <span className="sidebar-avatar">
              {settings.adminDisplayName.slice(0, 1).toUpperCase()}
            </span>
            {!sidebarCollapsed ? (
              <div className="sidebar-profile-meta">
                <strong>
                  {isSuper ? settings.adminDisplayName : "Regular Admin"}
                </strong>
                <span>
                  {isSuper
                    ? settings.adminEmail || "Advanced Admin"
                    : "Files & Notes access"}
                </span>
              </div>
            ) : null}
          </div>
          <button
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="icon-btn hide-mobile"
            onClick={() => setSidebarCollapsed((c) => !c)}
            type="button"
          >
            <MenuIcon />
          </button>
        </div>

        <nav className="sidebar-nav">
          {visibleNavItems.map((item) => {
            const badge =
              item.id === "files"
                ? files.length
                : item.id === "notes"
                  ? texts.length
                  : item.id === "visitors"
                    ? summary.activeVisitors
                    : undefined;

            return (
              <button
                aria-current={section === item.id ? "page" : undefined}
                className={`sidebar-link ${section === item.id ? "active" : ""}`}
                key={item.id}
                onClick={() => handleSelectSection(item.id)}
                title={item.label}
                type="button"
              >
                <span className="sidebar-icon">{item.renderIcon()}</span>
                {!sidebarCollapsed ? (
                  <>
                    <span className="sidebar-label">{item.label}</span>
                    {badge !== undefined ? (
                      <span className="sidebar-badge">{badge}</span>
                    ) : null}
                  </>
                ) : null}
              </button>
            );
          })}
        </nav>

        {!sidebarCollapsed ? (
          <div className="sidebar-foot">
            <div className="sidebar-storage-mini">
              <div className="sidebar-storage-row">
                <span>Vault storage</span>
                <strong>{formatBytes(totalStorageBytes)}</strong>
              </div>
              <p className="muted small">
                {storageReady ? "Vercel Blob active" : "PostgreSQL bytea active"}
              </p>
            </div>
          </div>
        ) : null}
      </aside>

      <div className="admin-main">
        {section === "files" ? (
          <section className="admin-section-stack">
            <div className="admin-section-header">
              <div>
                <p className="kicker">File Vault</p>
                <h2>Upload &amp; Manage Files</h2>
              </div>
              <span className="pill-stat">
                {files.length} files &middot; {formatBytes(totalStorageBytes)}
              </span>
            </div>

            <section className="panel">
              <div className="panel-heading">
                <div className="resource-icon file-type-icon">
                  <FileIcon />
                </div>
                <div>
                  <p className="kicker">Multi-file Uploader</p>
                  <h3>Upload to shared library</h3>
                </div>
              </div>
              <FileUploader
                allowedExtensions={settings.allowedExtensions}
                maxUploadMb={settings.maxUploadMb}
                onUploaded={(createdFile) => {
                  setFiles((prev) => [
                    createdFile,
                    ...prev.filter((item) => item.id !== createdFile.id)
                  ]);
                  refreshLogs();
                }}
                storageReady={storageReady}
              />
            </section>

            <section className="panel">
              <div className="section-title">
                <div>
                  <p className="kicker">Inventory &amp; Bulk Operations</p>
                  <h3>Stored files</h3>
                </div>
              </div>
              <AdminFileList
                analytics={fileAnalytics}
                canBulkDelete={isSuper}
                canReorder={isSuper}
                files={files}
                onBulkDeleted={(ids) => {
                  const idSet = new Set(ids);
                  setFiles((prev) => prev.filter((f) => !idSet.has(f.id)));
                  refreshLogs();
                }}
                onDeleted={(deletedId) => {
                  setFiles((prev) => prev.filter((f) => f.id !== deletedId));
                  refreshLogs();
                }}
                onReordered={(reordered) => {
                  setFiles(reordered);
                  refreshLogs();
                }}
              />
            </section>
          </section>
        ) : null}

        {section === "notes" ? (
          <section className="admin-section-stack">
            <div className="admin-section-header">
              <div>
                <p className="kicker">Notes Studio</p>
                <h2>Notes &amp; Drafts</h2>
              </div>
              <span className="pill-stat">
                {publishedCount} published &middot; {draftCount} drafts
              </span>
            </div>

            <section className="panel">
              <div className="panel-heading">
                <div className="resource-icon text-icon">
                  <TextIcon />
                </div>
                <div>
                  <p className="kicker">Author</p>
                  <h3>Compose note or draft</h3>
                </div>
              </div>
              <AdminTextComposer
                onCreated={(entry) => {
                  setTexts((prev) => [
                    entry,
                    ...prev.filter((item) => item.id !== entry.id)
                  ]);
                  refreshLogs();
                }}
              />
            </section>

            <section className="panel">
              <div className="section-title">
                <div>
                  <p className="kicker">Library Notes</p>
                  <h3>Manage published notes &amp; drafts</h3>
                </div>
              </div>
              <AdminTextList
                analytics={textAnalytics}
                canReorder={isSuper}
                onDeleted={(deletedId) => {
                  setTexts((prev) => prev.filter((t) => t.id !== deletedId));
                  refreshLogs();
                }}
                onReordered={(reordered) => {
                  setTexts(reordered);
                  refreshLogs();
                }}
                onUpdated={(updated) => {
                  setTexts((prev) =>
                    prev.map((t) => (t.id === updated.id ? updated : t))
                  );
                  refreshLogs();
                }}
                texts={texts}
              />
            </section>
          </section>
        ) : null}

        {isSuper && section === "visitors" ? (
          <section className="admin-section-stack">
            <div className="admin-section-header">
              <div>
                <p className="kicker">Audience Telemetry &amp; Metrics</p>
                <h2>Visitors &amp; Live Library Overview</h2>
              </div>
              <div className="header-actions-row">
                <span className="live-pill">
                  <span className="live-dot" />
                  <strong>{summary.activeVisitors}</strong> active (15s window)
                </span>
                <button
                  className="btn compact"
                  onClick={() => refreshVisitorsNow(false)}
                  type="button"
                >
                  <RefreshIcon />
                  Refresh
                </button>
              </div>
            </div>

            <div className="admin-kpi-grid">
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Total Visitors</span>
                  <UsersIcon />
                </div>
                <strong>{summary.totalVisitors.toLocaleString()}</strong>
                <small>Unique browser sessions</small>
              </div>

              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Today&apos;s Visitors</span>
                  <UserIcon />
                </div>
                <strong>{summary.todayVisitors.toLocaleString()}</strong>
                <small>Seen today (IST)</small>
              </div>

              <div className="kpi-card live-kpi">
                <div className="kpi-head">
                  <span>Active Now</span>
                  <span className="live-dot" />
                </div>
                <strong>{summary.activeVisitors.toLocaleString()}</strong>
                <small>Last 15s heartbeat</small>
              </div>

              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Total Page Views</span>
                  <EyeIcon />
                </div>
                <strong>{summary.pageViews.toLocaleString()}</strong>
                <small>Tracked route loads</small>
              </div>

              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Content Views</span>
                  <EyeIcon />
                </div>
                <strong>{summary.uniqueContentViews.toLocaleString()}</strong>
                <small>Distinct item views</small>
              </div>

              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Total Downloads</span>
                  <DownloadIcon />
                </div>
                <strong>{summary.totalDownloads.toLocaleString()}</strong>
                <small>File downloads logged</small>
              </div>

              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Uploaded Files</span>
                  <FileIcon />
                </div>
                <strong>{files.length.toLocaleString()}</strong>
                <small>{storageReady ? "Vercel Blob" : "PostgreSQL"}</small>
              </div>

              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Published Notes</span>
                  <TextIcon />
                </div>
                <strong>{publishedCount.toLocaleString()}</strong>
                <small>{draftCount} draft(s) saved</small>
              </div>

              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Storage Used</span>
                  <FolderIcon />
                </div>
                <strong>{formatBytes(totalStorageBytes)}</strong>
                <small>Max {settings.maxUploadMb} MB/upload</small>
              </div>
            </div>

            <AnalyticsCharts
              initialPoints={initialTimeSeries.points}
              initialTopFiles={topFiles}
              initialTopNotes={topNotes}
              initialTotals={initialTimeSeries.totals}
            />

            <section className="panel">
              <div className="section-title">
                <div>
                  <p className="kicker">Visitor History</p>
                  <h3>Recent browser sessions &amp; visitor details</h3>
                </div>
                {recentVisitors.length > 0 ? (
                  <button
                    className="btn compact danger-btn"
                    disabled={visitorsClearing}
                    onClick={() => setConfirmClearVisitors(true)}
                    type="button"
                  >
                    <TrashIcon />
                    {visitorsClearing ? "Clearing..." : "Clear History"}
                  </button>
                ) : null}
              </div>

              {recentVisitors.length === 0 ? (
                <div className="empty-box">No visitor sessions recorded yet.</div>
              ) : (
                <div className="table-scroll">
                  <table className="data-table visitors-table">
                    <thead>
                      <tr>
                        <th>Visitor</th>
                        <th>IP Address</th>
                        <th>Location</th>
                        <th>Status</th>
                        <th>Browser &amp; Device</th>
                        <th>Browser Time</th>
                        <th>First &amp; Last Seen (IST)</th>
                        <th>Visits</th>
                        <th>Activity &amp; Events</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {recentVisitors.map((v) => (
                        <tr key={v.id}>
                          <td>
                            <code>{v.sessionLabel}</code>
                            <small className="table-subline">
                              {v.referrer ? `via ${v.referrer}` : "Direct"}
                              {v.language ? ` · ${v.language}` : ""}
                            </small>
                          </td>
                          <td>
                            <code className="ip-pill">{v.ipAddress}</code>
                          </td>
                          <td>
                            {v.location || v.countryCode || (
                              <span className="muted">Unknown</span>
                            )}
                          </td>
                          <td>
                            <span
                              className={`status-badge ${v.isActive ? "status-published" : "status-draft"}`}
                            >
                              {v.isActive ? "Active now" : "Idle"}
                            </span>
                          </td>
                          <td>
                            <strong>{v.browser}</strong>
                            <span className="muted"> · {v.os}</span>
                            <small className="table-subline">
                              {v.deviceType}
                              {v.screenSize ? ` · ${v.screenSize}` : ""}
                            </small>
                          </td>
                          <td>
                            {v.timezone ? (
                              <>
                                <span>
                                  {formatDateInTimeZone(v.lastSeenAt, v.timezone)}
                                </span>
                                <small className="table-subline">
                                  {v.timezone}
                                  {v.utcOffset ? ` (${v.utcOffset})` : ""}
                                </small>
                              </>
                            ) : v.utcOffset ? (
                              <span>{v.utcOffset}</span>
                            ) : (
                              <span className="muted">Pending</span>
                            )}
                          </td>
                          <td>
                            <span>{formatDate(v.lastSeenAt)}</span>
                            <small className="table-subline">
                              First: {formatDate(v.firstSeenAt)}
                            </small>
                          </td>
                          <td>
                            <strong>
                              {v.uniqueVisitCount}{" "}
                              {v.uniqueVisitCount === 1 ? "visit" : "visits"}
                            </strong>
                            <small className="table-subline">
                              {v.returnVisitCount > 0
                                ? `${v.returnVisitCount} return`
                                : "First visit"}
                            </small>
                          </td>
                          <td>
                            <strong>
                              {v.eventCount}{" "}
                              {v.eventCount === 1 ? "event" : "events"}
                            </strong>
                            <small className="table-subline">
                              {v.pageCount} views · {v.downloadCount} dl ·{" "}
                              {v.copyCount} copies
                            </small>
                            <small className="table-subline">
                              Last: <code>{v.lastPath}</code>
                            </small>
                          </td>
                          <td className="table-action-cell">
                            <button
                              aria-label={`Delete visitor ${v.sessionLabel}`}
                              className="icon-btn danger compact-icon"
                              disabled={
                                visitorBusyId === v.id || visitorsClearing
                              }
                              onClick={() => handleDeleteVisitor(v.id)}
                              title="Delete visitor session from database"
                              type="button"
                            >
                              <TrashIcon />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </section>
        ) : null}

        {isSuper && section === "logs" ? (
          <section className="admin-section-stack">
            <div className="admin-section-header">
              <div>
                <p className="kicker">Audit Trail</p>
                <h2>Admin Activity Logs</h2>
              </div>
              <div className="header-actions-row">
                <select
                  aria-label="Filter logs by action"
                  className="input compact-select"
                  onChange={(e) => setLogActionFilter(e.target.value)}
                  value={logActionFilter}
                >
                  <option value="all">All actions</option>
                  {logActionTypes.map((action) => (
                    <option key={action} value={action}>
                      {action}
                    </option>
                  ))}
                </select>
                <button
                  className="btn compact"
                  disabled={logsLoading}
                  onClick={refreshLogs}
                  type="button"
                >
                  <RefreshIcon />
                  {logsLoading ? "Refreshing..." : "Refresh"}
                </button>
                {logs.length > 0 ? (
                  <button
                    className="btn compact danger-btn"
                    disabled={logsLoading}
                    onClick={() => setConfirmClearLogs(true)}
                    type="button"
                  >
                    <TrashIcon />
                    Clear All
                  </button>
                ) : null}
              </div>
            </div>

            <section className="panel">
              {filteredLogs.length === 0 ? (
                <div className="empty-box">
                  No activity logs matching this filter yet.
                </div>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>Summary &amp; Actor</th>
                        <th>IP Address</th>
                        <th>Location</th>
                        <th>Browser &amp; Device</th>
                        <th>Timestamp &amp; Local Time</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLogs.map((log) => (
                        <tr key={log.id}>
                          <td>
                            <span className="type-pill">{log.action}</span>
                          </td>
                          <td className="log-summary-cell">
                            <span>{log.summary}</span>
                            <small className="table-subline">
                              By {log.actor}
                              {log.language ? ` · ${log.language}` : ""}
                            </small>
                          </td>
                          <td>
                            <code className="ip-pill">{log.ipAddress}</code>
                          </td>
                          <td>
                            {log.location || log.countryCode || (
                              <span className="muted">Unknown</span>
                            )}
                          </td>
                          <td>
                            <strong>{log.browser}</strong>
                            <span className="muted"> · {log.os}</span>
                            <small className="table-subline">
                              {log.deviceType}
                            </small>
                          </td>
                          <td>
                            <span>{formatDate(log.createdAt)}</span>
                            {log.timezone ? (
                              <small className="table-subline">
                                Local:{" "}
                                {formatDateInTimeZone(log.createdAt, log.timezone)}{" "}
                                ({log.timezone})
                              </small>
                            ) : null}
                          </td>
                          <td className="table-action-cell">
                            <button
                              aria-label={`Delete activity log: ${log.summary}`}
                              className="icon-btn danger compact-icon"
                              disabled={logBusyId === log.id || logsLoading}
                              onClick={() => handleDeleteLog(log.id)}
                              title="Delete log from database"
                              type="button"
                            >
                              <TrashIcon />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </section>
        ) : null}

        {isSuper && section === "storage" ? (
          <section className="admin-section-stack">
            <div className="admin-section-header">
              <div>
                <p className="kicker">Capacity &amp; Assets</p>
                <h2>Storage Management</h2>
              </div>
              <span className="pill-stat">
                {formatBytes(totalStorageBytes)} across {files.length} files
              </span>
            </div>

            <section className="panel">
              <div className="section-title">
                <div>
                  <p className="kicker">Heavyweight Assets</p>
                  <h3>Largest uploaded files</h3>
                </div>
              </div>
              {largestFiles.length === 0 ? (
                <div className="empty-box">No uploaded files yet.</div>
              ) : (
                <div className="manage-list">
                  {largestFiles.map((file) => (
                    <div className="manage-card" key={file.id}>
                      <div className="manage-info">
                        <h3>{file.title}</h3>
                        <div className="meta-row">
                          <span>{file.fileName}</span>
                          <span>{formatBytes(file.sizeBytes)}</span>
                        </div>
                      </div>
                      <div className="manage-actions">
                        <Link
                          className="btn compact"
                          href={`/admin/files/${file.id}/edit`}
                        >
                          <EditIcon />
                          Edit
                        </Link>
                        <a
                          className="btn compact"
                          href={`/api/files/${file.id}?download=1`}
                        >
                          <DownloadIcon />
                          Download
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </section>
        ) : null}

        {isSuper && section === "settings" ? (
          <section className="admin-section-stack">
            <div className="admin-section-header">
              <div>
                <p className="kicker">Configuration</p>
                <h2>Workspace &amp; Admin Settings</h2>
              </div>
            </div>

            <div className="taxonomy-grid">
              <section className="panel">
                <div className="panel-heading">
                  <div className="resource-icon">
                    <SettingsIcon />
                  </div>
                  <div>
                    <p className="kicker">Branding, Limits &amp; Profile</p>
                    <h3>Site &amp; upload configuration</h3>
                  </div>
                </div>

                <form className="form" onSubmit={handleSaveSettings}>
                  <div className="form-grid-2">
                    <label className="field">
                      <span>Website Title</span>
                      <input
                        className="input"
                        onChange={(e) => setSiteTitle(e.target.value)}
                        required
                        type="text"
                        value={siteTitle}
                      />
                    </label>
                    <label className="field">
                      <span>Tagline</span>
                      <input
                        className="input"
                        onChange={(e) => setSiteTagline(e.target.value)}
                        type="text"
                        value={siteTagline}
                      />
                    </label>
                  </div>

                  <div className="form-grid-2">
                    <label className="field">
                      <span>Hero Eyebrow</span>
                      <input
                        className="input"
                        onChange={(e) => setHeroEyebrow(e.target.value)}
                        type="text"
                        value={heroEyebrow}
                      />
                    </label>
                    <label className="field">
                      <span>Default Theme</span>
                      <select
                        className="input"
                        onChange={(e) =>
                          setDefaultTheme(
                            e.target.value === "light" ? "light" : "dark"
                          )
                        }
                        value={defaultTheme}
                      >
                        <option value="dark">Obsidian Dark (Default)</option>
                        <option value="light">Clean Light</option>
                      </select>
                    </label>
                  </div>

                  <label className="field">
                    <span>Hero Heading</span>
                    <input
                      className="input"
                      onChange={(e) => setHeroHeading(e.target.value)}
                      type="text"
                      value={heroHeading}
                    />
                  </label>

                  <label className="field">
                    <span>Hero Description</span>
                    <textarea
                      className="textarea"
                      onChange={(e) => setHeroDescription(e.target.value)}
                      style={{ minHeight: 88 }}
                      value={heroDescription}
                    />
                  </label>

                  <div className="form-grid-2">
                    <label className="field">
                      <span>Admin Display Name</span>
                      <input
                        className="input"
                        onChange={(e) => setAdminDisplayName(e.target.value)}
                        type="text"
                        value={adminDisplayName}
                      />
                    </label>
                    <label className="field">
                      <span>Admin Contact Email</span>
                      <input
                        className="input"
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@example.com"
                        type="email"
                        value={adminEmail}
                      />
                    </label>
                  </div>

                  <div className="form-grid-2">
                    <label className="field">
                      <span>Max Upload Limit (MB)</span>
                      <input
                        className="input"
                        max={200}
                        min={1}
                        onChange={(e) => setMaxUploadMb(e.target.value)}
                        type="number"
                        value={maxUploadMb}
                      />
                    </label>
                    <label className="field">
                      <span>Allowed Extensions (* or comma list)</span>
                      <input
                        className="input"
                        onChange={(e) => setAllowedExtText(e.target.value)}
                        placeholder="* or pdf, txt, md, png, jpg, zip"
                        type="text"
                        value={allowedExtText}
                      />
                    </label>
                  </div>

                  <div className="form-actions">
                    <button
                      className="btn primary"
                      disabled={settingsSaving}
                      type="submit"
                    >
                      {settingsSaving ? "Saving..." : "Save Settings"}
                    </button>
                  </div>
                </form>
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div className="resource-icon">
                    <ShieldIcon />
                  </div>
                  <div>
                    <p className="kicker">Access Control</p>
                    <h3>Regular admin password</h3>
                  </div>
                </div>

                <p className="muted" style={{ marginBottom: 14 }}>
                  Update the password used by Regular Admin (Notes &amp; Files
                  only). Advanced Admin access remains separate.
                </p>

                <form className="form" onSubmit={handleUpdateRegularPassword}>
                  <label className="field">
                    <span>New Regular Admin Password</span>
                    <input
                      autoComplete="new-password"
                      className="input"
                      minLength={4}
                      onChange={(e) => setNewRegularPassword(e.target.value)}
                      placeholder="Minimum 4 characters"
                      required
                      type="password"
                      value={newRegularPassword}
                    />
                  </label>
                  <label className="field">
                    <span>Confirm New Password</span>
                    <input
                      autoComplete="new-password"
                      className="input"
                      minLength={4}
                      onChange={(e) =>
                        setConfirmRegularPassword(e.target.value)
                      }
                      placeholder="Re-enter new password"
                      required
                      type="password"
                      value={confirmRegularPassword}
                    />
                  </label>
                  <div className="form-actions">
                    <button
                      className="btn primary"
                      disabled={regularPwSaving}
                      type="submit"
                    >
                      {regularPwSaving
                        ? "Updating..."
                        : "Update Regular Password"}
                    </button>
                  </div>
                </form>
              </section>
            </div>
          </section>
        ) : null}
      </div>

      {confirmClearLogs ? (
        <ConfirmModal
          busy={logsLoading}
          confirmLabel="Clear all logs"
          danger
          description="Permanently delete every admin activity log entry from the database? This cannot be undone."
          onCancel={() => setConfirmClearLogs(false)}
          onConfirm={handleClearAllLogs}
          open
          title="Clear activity logs?"
        />
      ) : null}

      {confirmClearVisitors ? (
        <ConfirmModal
          busy={visitorsClearing}
          confirmLabel="Clear visitor history"
          danger
          description="Permanently delete all visitor session records and visit events from the database? This cannot be undone."
          onCancel={() => setConfirmClearVisitors(false)}
          onConfirm={handleClearAllVisitors}
          open
          title="Clear all visitor history?"
        />
      ) : null}
    </div>
  );
}
