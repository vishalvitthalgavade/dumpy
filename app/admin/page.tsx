import Link from "next/link";
import { redirect } from "next/navigation";
import { deleteFileAction, deleteTextAction, logoutAction } from "@/app/actions";
import { AdminFileList } from "@/components/AdminFileList";
import { AdminTextComposer } from "@/components/AdminTextComposer";
import { AdminTextList } from "@/components/AdminTextList";
import { FileUploader } from "@/components/FileUploader";
import { SetupNotice } from "@/components/SetupNotice";
import {
  getCachedAnalyticsSummary,
  getCachedFileAnalyticsMap,
  getCachedTextAnalyticsMap,
  getCachedTopViewedFiles,
  getCachedTopViewedTexts
} from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import {
  getCachedFiles,
  getCachedTextEntries,
  getCachedTotalStorageBytes
} from "@/lib/db";
import { formatBytes } from "@/lib/format";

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

  const [summary, fileAnalytics, textAnalytics, topFiles, topTexts] =
    await Promise.all([
      getCachedAnalyticsSummary().catch(() => ({
        totalVisitors: 0,
        todayVisitors: 0,
        activeVisitors: 0,
        uniqueContentViews: 0,
        pageViews: 0
      })),
      getCachedFileAnalyticsMap().catch(() => ({})),
      getCachedTextAnalyticsMap().catch(() => ({})),
      getCachedTopViewedFiles().catch(() => []),
      getCachedTopViewedTexts().catch(() => [])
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

      <section className="admin-hero">
        <div>
          <p className="kicker">Control room</p>
          <h2>Manage your shelf</h2>
          <p className="muted">
            Upload files, publish text notes, and track how visitors use your library.
          </p>
        </div>
        <div className="admin-hero-badge">
          <strong>{formatBytes(storage)}</strong>
          <span>File storage used</span>
        </div>
      </section>

      <section className="analytics-grid" aria-label="Traffic overview">
        {(
          [
            ["Visitors", summary.totalVisitors],
            ["Today", summary.todayVisitors],
            ["Active now", summary.activeVisitors],
            ["Content views", summary.uniqueContentViews],
            ["Page views", summary.pageViews]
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
          <FileUploader storageReady={Boolean(process.env.BLOB_READ_WRITE_TOKEN)} />
        </section>

        <section className="panel" id="admin-compose">
          <div className="panel-heading">
            <div>
              <p className="kicker">Compose</p>
              <h3>Save a text note</h3>
            </div>
          </div>
          <AdminTextComposer />
        </section>
      </div>

      <AdminFileList
        analyticsById={fileAnalytics}
        deleteAction={deleteFileAction}
        files={files}
      />

      <AdminTextList
        analyticsById={textAnalytics}
        deleteAction={deleteTextAction}
        entries={texts}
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
                    <Link className="insights-title" href={`/admin/files/${item.id}/edit`}>
                      {item.title}
                    </Link>
                    <span className="count-badge">{item.totalViews} views</span>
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
                    <Link className="insights-title" href={`/admin/texts/${item.id}/edit`}>
                      {item.title}
                    </Link>
                    <span className="count-badge">{item.totalViews} views</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
