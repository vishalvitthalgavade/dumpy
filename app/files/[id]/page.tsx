import { notFound } from "next/navigation";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { BackToShelfButton } from "@/components/BackToShelfButton";
import { DataNotice } from "@/components/DataNotice";
import { DownloadIcon, EyeIcon, FileIcon } from "@/components/Icons";
import { RelatedResources } from "@/components/RelatedResources";
import { SetupNotice } from "@/components/SetupNotice";
import { TextReader } from "@/components/TextReader";
import { getCachedFileAnalytics } from "@/lib/analytics";
import { getMissingConfig } from "@/lib/config";
import {
  getCachedFileMeta,
  getCachedFileTextContent,
  getRelatedResources,
  isValidUuid
} from "@/lib/db";
import { formatBytes, formatShortDate } from "@/lib/format";
import {
  countWordsAndLines,
  getFileExtension,
  isTextFile
} from "@/lib/text-files";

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

  const [meta, analytics] = await Promise.all([
    getCachedFileMeta(id).catch(() => undefined),
    getCachedFileAnalytics(id).catch(() => ({
      totalViews: 0,
      uniqueViews: 0,
      downloads: 0,
      copies: 0,
      lastViewed: null
    }))
  ]);

  if (meta === undefined) {
    return <DataNotice />;
  }
  if (!meta) {
    notFound();
  }

  const canReadText =
    isTextFile(meta.fileName, meta.mimeType) && meta.sizeBytes <= MAX_INLINE_TEXT_BYTES;

  const [textContent, related] = await Promise.all([
    canReadText ? getCachedFileTextContent(id).catch(() => null) : Promise.resolve(null),
    getRelatedResources({
      excludeId: meta.id,
      category: meta.category,
      tags: meta.tags,
      limit: 3
    }).catch(() => ({ files: [], notes: [] }))
  ]);

  const ext = getFileExtension(meta.fileName);
  const isMarkdown = ext === "md" || ext === "markdown";
  const lineCount =
    textContent !== null ? countWordsAndLines(textContent).lines : null;

  return (
    <main className="shell">
      <AnalyticsTracker path={`/files/${meta.id}`} />
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Dumpyard</h1>
            <p>{formatShortDate(meta.createdAt)}</p>
          </div>
        </div>
        <nav className="nav">
          <BackToShelfButton className="btn compact" />
          <a className="btn compact" href={`/api/files/${meta.id}?download=1`}>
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
          <span>{formatShortDate(meta.createdAt)}</span>
          {lineCount !== null ? (
            <span>{lineCount.toLocaleString()} lines</span>
          ) : null}
          <span>
            <EyeIcon /> {analytics.totalViews} views
          </span>
        </div>

        <h2>{meta.title}</h2>

        {textContent !== null ? (
          <TextReader
            content={textContent}
            defaultMono={!isMarkdown}
            downloadFileName={meta.fileName}
            downloadHref={`/api/files/${meta.id}?download=1`}
            resourceId={meta.id}
            resourceType="file"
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

      <RelatedResources files={related.files} notes={related.notes} />
    </main>
  );
}
