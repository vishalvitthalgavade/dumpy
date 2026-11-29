import Link from "next/link";
import { redirect } from "next/navigation";
import { logoutAction } from "@/app/actions";
import { AdminWorkspace } from "@/components/AdminWorkspace";
import { SetupNotice } from "@/components/SetupNotice";
import {
  getAllContentAnalyticsMaps,
  getAnalyticsSummary,
  getAnalyticsTimeSeries,
  getRecentVisitors,
  getTopViewedFiles,
  getTopViewedTexts
} from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import {
  getAdminActivityLogs,
  getCachedFiles,
  getCachedTextEntries,
  getSiteSettings
} from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Admin() {
  const missing = getMissingConfig();
  if (missing.length) return <SetupNotice missing={missing} />;
  if (!(await isAdmin())) redirect("/admin/login");

  let files;
  let texts;
  let settings;
  let logs;

  try {
    [files, texts, settings, logs] = await Promise.all([
      getCachedFiles(),
      getCachedTextEntries(),
      getSiteSettings(),
      getAdminActivityLogs(60)
    ]);
  } catch (error) {
    console.error("[admin] failed to load dashboard", error);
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

  const [
    summary,
    analyticsMaps,
    initialTimeSeries,
    topFiles,
    topNotes,
    recentVisitors
  ] = await Promise.all([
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

  const { files: fileAnalytics, texts: textAnalytics } = analyticsMaps;

  return (
    <main className="shell admin-shell">
      <header className="topbar admin-topbar saas-topbar">
        <div className="brand">
          <div className="mark">
            {settings.siteTitle.slice(0, 1).toUpperCase() || "D"}
          </div>
          <div>
            <h1>{settings.siteTitle} Admin</h1>
            <p>{settings.siteTagline}</p>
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
        fileAnalytics={fileAnalytics}
        initialFiles={files}
        initialLogs={logs}
        initialRecentVisitors={recentVisitors}
        initialSettings={settings}
        initialTimeSeries={initialTimeSeries}
        initialTexts={texts}
        storageReady={Boolean(process.env.BLOB_READ_WRITE_TOKEN)}
        summary={summary}
        textAnalytics={textAnalytics}
        topFiles={topFiles}
        topNotes={topNotes}
      />
    </main>
  );
}
