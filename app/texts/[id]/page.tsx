import Link from "next/link";
import { notFound } from "next/navigation";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { BackToShelfButton } from "@/components/BackToShelfButton";
import { DataNotice } from "@/components/DataNotice";
import { EyeIcon, TextIcon } from "@/components/Icons";
import { RelatedResources } from "@/components/RelatedResources";
import { SetupNotice } from "@/components/SetupNotice";
import { TextReader } from "@/components/TextReader";
import { getCachedTextAnalytics } from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import {
  getCachedTextEntry,
  getRelatedResources,
  isValidUuid
} from "@/lib/db";
import { formatShortDate } from "@/lib/format";
import { countWordsAndLines } from "@/lib/text-files";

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

  const [entry, admin, analytics] = await Promise.all([
    getCachedTextEntry(id).catch(() => undefined),
    isAdmin().catch(() => false),
    getCachedTextAnalytics(id).catch(() => ({
      totalViews: 0,
      uniqueViews: 0,
      downloads: 0,
      copies: 0,
      lastViewed: null
    }))
  ]);

  if (entry === undefined) {
    return <DataNotice />;
  }

  if (!entry || (entry.status === "draft" && !admin)) {
    notFound();
  }

  const [related] = await Promise.all([
    getRelatedResources({
      excludeId: entry.id,
      category: entry.category,
      tags: entry.tags,
      limit: 3
    }).catch(() => ({ files: [], notes: [] }))
  ]);

  const { lines } = countWordsAndLines(entry.content);

  return (
    <main className="shell">
      <AnalyticsTracker path={`/texts/${entry.id}`} />
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Dumpyard</h1>
            <p>{formatShortDate(entry.createdAt)}</p>
          </div>
        </div>
        <nav className="nav">
          <BackToShelfButton className="btn compact" />
          <Link className="btn compact" href="/admin" prefetch={false}>
            Admin
          </Link>
        </nav>
      </header>

      <article className="text-document">
        <div className="document-meta">
          <div className="resource-icon text-icon">
            <TextIcon />
          </div>
          <span>{formatShortDate(entry.createdAt)}</span>
          <span>{lines.toLocaleString()} lines</span>
          <span>
            <EyeIcon /> {analytics.totalViews} views
          </span>
        </div>
        <h2>{entry.title}</h2>
        <TextReader
          content={entry.content}
          downloadFileName={safeTextFileName(entry.title)}
          resourceId={entry.id}
          resourceType="note"
        />
      </article>

      <RelatedResources files={related.files} notes={related.notes} />
    </main>
  );
}
