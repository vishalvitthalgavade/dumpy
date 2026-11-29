import Link from "next/link";
import { redirect } from "next/navigation";
import { logoutAction } from "@/app/actions";
import { AdminWorkspace, type AdminSection } from "@/components/AdminWorkspace";
import { SetupNotice } from "@/components/SetupNotice";
import {
  getAllContentAnalyticsMaps,
  getAnalyticsSummary,
  getAnalyticsTimeSeries,
  getRecentVisitors,
  getTopViewedFiles,
  getTopViewedTexts
} from "@/lib/analytics";
import { getAdminRole } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import {
  getAdminActivityLogs,
  getCachedFiles,
  getCachedTextEntries,
  getSiteSettings
} from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Admin({
  searchParams
}: {
  searchParams: Promise<{ section?: string; updated?: string }>;
}) {
  const missing = getMissingConfig();
  if (missing.length) return <SetupNotice missing={missing} />;

  const [role, resolvedParams] = await Promise.all([
    getAdminRole(),
    searchParams
  ]);
  if (!role) redirect("/admin/login");

  const isSuper = role === "super";
  const requestedSection = resolvedParams?.section;
  const initialSection: AdminSection =
    requestedSection === "files"
      ? "files"
      : isSuper &&
          (requestedSection === "visitors" ||
            requestedSection === "logs" ||
            requestedSection === "storage" ||
            requestedSection === "settings")
        ? requestedSection
        : "notes";
  const updatedNotice =
    resolvedParams?.updated === "note" || resolvedParams?.updated === "file"
      ? resolvedParams.updated
      : undefined;

  let dashboardData;
  try {
    if (!isSuper) {
      const [files, texts, settings] = await Promise.all([
        getCachedFiles(),
        getCachedTextEntries(),
        getSiteSettings()
      ]);

      dashboardData = {
        files,
        texts,
        settings,
        logs: [],
        recentVisitors: [],
        summary: {
          totalVisitors: 0,
          todayVisitors: 0,
          activeVisitors: 0,
          uniqueContentViews: 0,
          pageViews: 0,
          totalDownloads: 0,
          totalCopies: 0
        },
        analyticsMaps: { files: {}, texts: {} },
        initialTimeSeries: {
          points: [],
          totals: { visitors: 0, views: 0, downloads: 0, copies: 0 }
        },
        topFiles: [],
        topNotes: []
      };
    } else {
      const [
        files,
        texts,
        settings,
        logs,
        summary,
        analyticsMaps,
        initialTimeSeries,
        topFiles,
        topNotes,
        recentVisitors
      ] = await Promise.all([
        getCachedFiles(),
        getCachedTextEntries(),
        getSiteSettings(),
        getAdminActivityLogs(60).catch(() => []),
        getAnalyticsSummary().catch(() => ({
          totalVisitors: 0,
          todayVisitors: 0,
          activeVisitors: 0,
          uniqueContentViews: 0,
          pageViews: 0,
          totalDownloads: 0,
          totalCopies: 0
        })),
        getAllContentAnalyticsMaps().catch(() => ({ files: {}, texts: {} })),
        getAnalyticsTimeSeries({ range: "30d" }).catch(() => ({
          points: [],
          totals: { visitors: 0, views: 0, downloads: 0, copies: 0 }
        })),
        getTopViewedFiles(6).catch(() => []),
        getTopViewedTexts(6).catch(() => []),
        getRecentVisitors(25).catch(() => [])
      ]);

      dashboardData = {
        files,
        texts,
        settings,
        logs,
        recentVisitors,
        summary,
        analyticsMaps,
        initialTimeSeries,
        topFiles,
        topNotes
      };
    }
  } catch (error) {
    console.error("[admin] failed to load dashboard", error);
    dashboardData = null;
  }

  if (!dashboardData) {
    return (
      <main className="shell">
        <section className="panel">
          <h2>Dashboard temporarily unavailable</h2>
          <p className="muted">
            The database could not be reached. Check DATABASE_URL and try again.
          </p>
        </section>
      </main>
    );
  }

  const {
    files,
    texts,
    settings,
    logs,
    recentVisitors,
    summary,
    analyticsMaps,
    initialTimeSeries,
    topFiles,
    topNotes
  } = dashboardData;

  return (
    <main className="shell admin-shell">
      <header className="topbar admin-topbar saas-topbar">
        <div className="brand">
          <div className="mark">
            {settings.siteTitle.slice(0, 1).toUpperCase() || "D"}
          </div>
          <div>
            <h1>{settings.siteTitle} Admin</h1>
            <p>
              {isSuper
                ? "Advanced Admin · Full Control"
                : "Regular Admin · Notes & Files"}
            </p>
          </div>
        </div>
        <nav className="nav">
          <Link className="btn compact" href="/">
            Public shelf
          </Link>
          <form action={logoutAction}>
            <button className="btn compact" type="submit">
              Sign out
            </button>
          </form>
        </nav>
      </header>

      <AdminWorkspace
        fileAnalytics={analyticsMaps.files}
        initialFiles={files}
        initialLogs={logs}
        initialRecentVisitors={recentVisitors}
        initialSection={initialSection}
        initialSettings={settings}
        initialTimeSeries={initialTimeSeries}
        initialTexts={texts}
        role={role}
        storageReady={Boolean(process.env.BLOB_READ_WRITE_TOKEN)}
        summary={summary}
        textAnalytics={analyticsMaps.texts}
        topFiles={topFiles}
        topNotes={topNotes}
        updatedNotice={updatedNotice}
      />
    </main>
  );
}
