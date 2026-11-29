import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { updateFileAction } from "@/app/actions";
import { AdminFileReplace } from "@/components/AdminFileReplace";
import { DataNotice } from "@/components/DataNotice";
import {
  DownloadIcon,
  EditIcon,
  EyeIcon,
  FileIcon,
  UserIcon
} from "@/components/Icons";
import { SetupNotice } from "@/components/SetupNotice";
import { SubmitButton } from "@/components/SubmitButton";
import { getCachedFileAnalytics } from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import { getFileMeta, isValidUuid } from "@/lib/db";
import { formatBytes, formatDate } from "@/lib/format";
import { isTextFile } from "@/lib/text-files";

export const dynamic = "force-dynamic";

export default async function EditFile({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ updated?: string; error?: string }>;
}) {
  const missingConfig = getMissingConfig();
  if (missingConfig.length > 0) {
    return <SetupNotice missing={missingConfig} />;
  }

  if (!(await isAdmin())) {
    redirect("/admin/login");
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    notFound();
  }

  const [{ updated, error }, file, analytics] = await Promise.all([
    searchParams,
    getFileMeta(id).catch(() => undefined),
    getCachedFileAnalytics(id).catch(() => ({
      totalViews: 0,
      uniqueViews: 0,
      lastViewed: null
    }))
  ]);

  if (file === undefined) {
    return <DataNotice />;
  }

  if (!file) {
    notFound();
  }

  const textReadable = isTextFile(file.fileName, file.mimeType);

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Edit File</h1>
            <p>Uploaded {formatDate(file.createdAt)}</p>
          </div>
        </div>
        <nav className="nav">
          <Link className="btn compact" href="/admin?section=files">
            Admin
          </Link>
          <Link
            className="btn compact"
            href={textReadable ? `/files/${file.id}` : `/api/files/${file.id}`}
          >
            <EyeIcon />
            {textReadable ? "Read" : "Open"}
          </Link>
          <a className="btn compact" href={`/api/files/${file.id}?download=1`}>
            <DownloadIcon />
            Download
          </a>
        </nav>
      </header>

      <section className="panel edit-panel">
        {updated === "1" ? (
          <div className="toast" role="status">
            File updated successfully.
          </div>
        ) : null}
        {error === "1" ? (
          <div className="toast error" role="alert">
            A non-empty title is required.
          </div>
        ) : null}

        <div className="panel-heading">
          <div className="resource-icon file-type-icon">
            <FileIcon />
          </div>
          <div>
            <p className="kicker">File vault</p>
            <h3>Update stored file details</h3>
          </div>
        </div>

        <div className="meta-row" style={{ marginBottom: 14 }}>
          <span>{file.fileName}</span>
          <span>{formatBytes(file.sizeBytes)}</span>
          <span>Uploaded {formatDate(file.createdAt)}</span>
          {file.updatedAt && file.updatedAt !== file.createdAt ? (
            <span>Modified {formatDate(file.updatedAt)}</span>
          ) : null}
          <span>
            <EyeIcon /> {analytics.totalViews} views
          </span>
          <span>
            <DownloadIcon /> {file.downloadCount} downloads
          </span>
          <span>
            <UserIcon /> {analytics.uniqueViews} unique visitors
          </span>
        </div>

        <form action={updateFileAction} className="form">
          <input name="id" type="hidden" value={file.id} />

          <div className="form-grid-2">
            <label className="field">
              <span>Display Title</span>
              <input
                className="input"
                defaultValue={file.title}
                name="title"
                required
                type="text"
              />
            </label>
            <label className="field">
              <span>
                Filename <em>(keep extension for type detection)</em>
              </span>
              <input
                className="input"
                defaultValue={file.fileName}
                name="fileName"
                required
                type="text"
              />
            </label>
          </div>

          <div className="form-actions">
            <SubmitButton pendingLabel="Saving...">
              <EditIcon />
              Save Changes
            </SubmitButton>
            <Link className="btn" href="/admin?section=files">
              Back to Admin
            </Link>
          </div>
        </form>
      </section>

      <AdminFileReplace currentFileName={file.fileName} fileId={file.id} />
    </main>
  );
}
