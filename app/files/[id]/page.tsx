import Link from "next/link";
import { notFound } from "next/navigation";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { DataNotice } from "@/components/DataNotice";
import { DownloadIcon, EyeIcon, FileIcon, UserIcon } from "@/components/Icons";
import { SetupNotice } from "@/components/SetupNotice";
import { TextReader } from "@/components/TextReader";
import { getCachedFileAnalytics } from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import { getCachedFileMeta, getFile, isValidUuid } from "@/lib/db";
import { formatBytes, formatDate, formatShortDate } from "@/lib/format";
import { isTextFile } from "@/lib/text-files";

export const dynamic = "force-dynamic";

const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024;

export default async function FileReaderPage({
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

  const [meta, admin] = await Promise.all([
    getCachedFileMeta(id).catch(() => undefined),
    isAdmin().catch(() => false)
  ]);

  if (meta === undefined) {
    return <DataNotice />;
  }
  if (!meta) {
    notFound();
  }

  const canReadText =
    isTextFile(meta.fileName, meta.mimeType) && meta.sizeBytes <= MAX_INLINE_TEXT_BYTES;

  let textContent: string | null = null;
  if (canReadText) {
    const fileRecord = await getFile(id).catch(() => null);
    if (fileRecord?.data) {
      textContent = fileRecord.data.toString("utf8");
    } else if (fileRecord?.blob_url) {
      try {
        const res = await fetch(fileRecord.blob_url, { next: { revalidate: 300 } });
        if (res.ok) {
          textContent = await res.text();
        }
      } catch {
        textContent = null;
      }
    }
  }

  const analytics = await getCachedFileAnalytics(meta.id).catch(() => ({
    totalViews: 0,
    uniqueViews: 0,
    lastViewed: null
  }));

  return (
    <main className="shell">
      <AnalyticsTracker path={`/files/${meta.id}`} />
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Dumpyard</h1>
            <p>{admin ? formatDate(meta.createdAt) : formatShortDate(meta.createdAt)}</p>
          </div>
        </div>
        <nav className="nav">
          <Link className="btn" href="/">
            Back to shelf
          </Link>
          <a className="btn" href={`/api/files/${meta.id}?download=1`}>
            <DownloadIcon />
            Download
          </a>
        </nav>
      </header>

      <article className="text-document">
        <div className="document-meta">
          <div className="resource-icon file-type-icon">
            <strong>{meta.fileName.split(".").pop()?.toUpperCase() || "FILE"}</strong>
          </div>
          <span>
            Saved {admin ? formatDate(meta.createdAt) : formatShortDate(meta.createdAt)}
          </span>
          {textContent !== null ? (
            <span>{textContent.length.toLocaleString()} chars</span>
          ) : null}
          <span>
            <EyeIcon /> {analytics.totalViews} views
          </span>
          {admin ? (
            <>
              <span>{meta.fileName}</span>
              <span>{formatBytes(meta.sizeBytes)}</span>
              <span>
                <UserIcon /> {analytics.uniqueViews} unique visitors
              </span>
            </>
          ) : null}
        </div>

        <h2>{meta.title}</h2>

        {textContent !== null ? (
          <TextReader
            content={textContent}
            defaultMono
            downloadFileName={meta.fileName}
            downloadHref={`/api/files/${meta.id}?download=1`}
            sharePath={`/files/${meta.id}`}
            showDetailedStats={admin}
          />
        ) : (
          <div className="empty" style={{ marginTop: 18 }}>
            <FileIcon className="empty-icon" />
            <strong>
              {canReadText
                ? "Could not load text preview"
                : "Preview not available in text reader"}
            </strong>
            <span>
              {meta.sizeBytes > MAX_INLINE_TEXT_BYTES
                ? "This file is larger than 2 MB. Open or download it directly."
                : "Open the file in your browser or download it to view."}
            </span>
            <div className="hero-actions" style={{ marginTop: 12 }}>
              <a className="btn primary" href={`/api/files/${meta.id}`}>
                <EyeIcon />
                Open file
              </a>
              <a className="btn" href={`/api/files/${meta.id}?download=1`}>
                <DownloadIcon />
                Download ({formatBytes(meta.sizeBytes)})
              </a>
            </div>
          </div>
        )}
      </article>
    </main>
  );
}
