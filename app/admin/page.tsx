import Link from "next/link";
import { redirect } from "next/navigation";
import { logoutAction } from "@/app/actions";
import { AdminWorkspace } from "@/components/AdminWorkspace";
import { SetupNotice } from "@/components/SetupNotice";
import {
  getCachedAnalyticsSummary,
  getCachedFileAnalyticsMap,
  getCachedTextAnalyticsMap
} from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import {
  getCachedFiles,
  getCachedTextEntries,
  getCachedTotalStorageBytes
} from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Admin() {
  const missing = getMissingConfig();
  if (missing.length) return <SetupNotice missing={missing} />;
  if (!(await isAdmin())) redirect("/admin/login");

  let files;
  let texts;
  let storage = 0;

  try {
    [files, texts, storage] = await Promise.all([
      getCachedFiles(),
      getCachedTextEntries(),
      getCachedTotalStorageBytes()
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

  const [summary, fileAnalytics, textAnalytics] = await Promise.all([
    getCachedAnalyticsSummary().catch(() => ({
      totalVisitors: 0,
      todayVisitors: 0,
      activeVisitors: 0,
      uniqueContentViews: 0,
      pageViews: 0
    })),
    getCachedFileAnalyticsMap().catch(() => ({})),
    getCachedTextAnalyticsMap().catch(() => ({}))
  ]);

  return (
    <main className="shell admin-shell">
      <header className="topbar admin-topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Dumpyard</h1>
            <p>Admin workspace</p>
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
        initialStorageBytes={storage}
        initialTexts={texts}
        storageReady={Boolean(process.env.BLOB_READ_WRITE_TOKEN)}
        summary={summary}
        textAnalytics={textAnalytics}
      />
    </main>
  );
}
