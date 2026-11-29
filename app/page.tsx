import Link from "next/link";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { DataNotice } from "@/components/DataNotice";
import { PublicShelf } from "@/components/PublicShelf";
import { SetupNotice } from "@/components/SetupNotice";
import { TextShelf } from "@/components/TextShelf";
import { getCachedAllContentAnalyticsMaps } from "@/lib/analytics";
import { getMissingConfig } from "@/lib/config";
import { getCachedFiles, getCachedTextEntries } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Home() {
  const missingConfig = getMissingConfig();
  if (missingConfig.length) return <SetupNotice missing={missingConfig} />;

  let files;
  let texts;
  let analyticsMaps: {
    files: Record<string, { totalViews: number; uniqueViews: number; lastViewed: string | null }>;
    texts: Record<string, { totalViews: number; uniqueViews: number; lastViewed: string | null }>;
  } = { files: {}, texts: {} };
  try {
    [files, texts, analyticsMaps] = await Promise.all([
      getCachedFiles(),
      getCachedTextEntries(),
      getCachedAllContentAnalyticsMaps().catch(() => ({ files: {}, texts: {} }))
    ]);
  } catch (error) {
    console.error("[home] failed to load shelf", error);
    return <DataNotice />;
  }

  const { files: fileAnalytics, texts: textAnalytics } = analyticsMaps;

  return (
    <main className="shell">
      <AnalyticsTracker path="/" />
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Dumpyard</h1>
            <p>developed by a cheater for cheaters</p>
          </div>
        </div>
        <nav aria-label="Main navigation" className="nav public-nav">
          <a className="nav-link" href="#files">
            Files
          </a>
          <a className="nav-link" href="#texts">
            Notes
          </a>
          <Link className="btn compact" href="/admin" prefetch={false}>
            Admin
          </Link>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-content">
          <div className="eyebrow">A simple, shared library</div>
          <h2>Your resources, ready when you need them.</h2>
          <p>
            Browse a thoughtfully organized collection of shared files and notes.
            Search, sort, read, copy text in one tap, and download from any device.
          </p>
          <div className="hero-actions">
            <a className="btn primary" href="#files">
              Browse files
            </a>
            <a className="btn" href="#texts">
              Read notes
            </a>
          </div>
        </div>
        <div className="hero-panel">
          <div className="stat-card">
            <strong>{files.length}</strong>
            <span>Files available</span>
          </div>
          <div className="stat-card">
            <strong>{texts.length}</strong>
            <span>Saved notes</span>
          </div>
        </div>
      </section>

      <nav className="quick-jump-bar mobile-only-jump" aria-label="Jump to section">
        <a className="jump-pill" href="#files">
          Files ({files.length})
        </a>
        <a className="jump-pill" href="#texts">
          Notes ({texts.length})
        </a>
      </nav>

      <div className="grid">
        <div id="files">
          <PublicShelf analyticsById={fileAnalytics} pdfs={files} />
        </div>
        <div id="texts">
          <TextShelf analyticsById={textAnalytics} entries={texts} />
        </div>
      </div>
    </main>
  );
}
