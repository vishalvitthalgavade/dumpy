import Link from "next/link";
import { notFound } from "next/navigation";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { DataNotice } from "@/components/DataNotice";
import { EyeIcon, TextIcon, UserIcon } from "@/components/Icons";
import { SetupNotice } from "@/components/SetupNotice";
import { TextReader } from "@/components/TextReader";
import { getCachedTextAnalytics } from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import { getCachedTextEntry, isValidUuid } from "@/lib/db";
import { formatDate, formatShortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

function safeTextFileName(title: string) {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return `${cleaned || "note"}.txt`;
}

export default async function TextView({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const missingConfig = getMissingConfig();
  if (missingConfig.length > 0) {
    return <SetupNotice missing={missingConfig} />;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    notFound();
  }

  const [entry, admin] = await Promise.all([
    getCachedTextEntry(id).catch(() => undefined),
    isAdmin().catch(() => false)
  ]);

  if (entry === undefined) {
    return <DataNotice />;
  }

  if (!entry) {
    notFound();
  }

  const analytics = await getCachedTextAnalytics(entry.id).catch(() => ({
    totalViews: 0,
    uniqueViews: 0,
    lastViewed: null
  }));

  return (
    <main className="shell">
      <AnalyticsTracker path={`/texts/${entry.id}`} />
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Dumpyard</h1>
            <p>{admin ? formatDate(entry.createdAt) : formatShortDate(entry.createdAt)}</p>
          </div>
        </div>
        <nav className="nav">
          <Link className="btn" href="/">
            Back to shelf
          </Link>
          <Link className="btn" href="/admin" prefetch={false}>
            Admin
          </Link>
        </nav>
      </header>

      <article className="text-document">
        <div className="document-meta">
          <div className="resource-icon text-icon">
            <TextIcon />
          </div>
          <span>
            Saved {admin ? formatDate(entry.createdAt) : formatShortDate(entry.createdAt)}
          </span>
          {admin && entry.updatedAt !== entry.createdAt ? (
            <span>Updated {formatDate(entry.updatedAt)}</span>
          ) : null}
          <span>{entry.characterCount.toLocaleString()} chars</span>
          <span>
            <EyeIcon /> {analytics.totalViews} views
          </span>
          {admin ? (
            <span>
              <UserIcon /> {analytics.uniqueViews} unique visitors
            </span>
          ) : null}
        </div>
        <h2>{entry.title}</h2>
        <TextReader
          content={entry.content}
          downloadFileName={safeTextFileName(entry.title)}
          sharePath={`/texts/${entry.id}`}
          showDetailedStats={admin}
        />
      </article>
    </main>
  );
}
