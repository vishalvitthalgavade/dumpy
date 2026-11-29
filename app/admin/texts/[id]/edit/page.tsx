import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminTextEditForm } from "@/components/AdminTextEditForm";
import { CopyTextButton } from "@/components/CopyTextButton";
import { DataNotice } from "@/components/DataNotice";
import { EditIcon, EyeIcon, UserIcon } from "@/components/Icons";
import { SetupNotice } from "@/components/SetupNotice";
import { getCachedTextAnalytics } from "@/lib/analytics";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import { getTextEntry, isValidUuid } from "@/lib/db";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function EditText({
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

  const [{ updated, error }, entry, analytics] = await Promise.all([
    searchParams,
    getTextEntry(id).catch(() => undefined),
    getCachedTextAnalytics(id).catch(() => ({
      totalViews: 0,
      uniqueViews: 0,
      lastViewed: null
    }))
  ]);

  if (entry === undefined) {
    return <DataNotice />;
  }

  if (!entry) {
    notFound();
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Edit Note</h1>
            <p>Saved {formatDate(entry.createdAt)}</p>
          </div>
        </div>
        <nav className="nav">
          <Link className="btn compact" href="/admin?section=notes">
            Admin
          </Link>
          <Link className="btn compact" href={`/texts/${entry.id}`}>
            <EyeIcon />
            View
          </Link>
          <CopyTextButton
            className="btn compact"
            content={entry.content}
            label="Copy text"
            showLabel
          />
        </nav>
      </header>

      <section className="panel edit-panel">
        {updated === "1" ? (
          <div className="toast" role="status">
            Note updated successfully.
          </div>
        ) : null}
        {error === "1" ? (
          <div className="toast error" role="alert">
            Both headline and text are required.
          </div>
        ) : null}

        <div className="panel-heading">
          <div className="resource-icon text-icon">
            <EditIcon />
          </div>
          <div>
            <p className="kicker">Editor</p>
            <h3>Refine saved note</h3>
          </div>
        </div>

        <div className="meta-row" style={{ marginBottom: 14 }}>
          <span className={`status-badge status-${entry.status}`}>
            {entry.status === "draft" ? "Draft" : "Published"}
          </span>
          <span>Saved {formatDate(entry.createdAt)}</span>
          {entry.updatedAt !== entry.createdAt ? (
            <span>Updated {formatDate(entry.updatedAt)}</span>
          ) : null}
          <span>
            <EyeIcon /> {analytics.totalViews} views
          </span>
          <span>{entry.copyCount} copies</span>
          <span>
            <UserIcon /> {analytics.uniqueViews} unique visitors
          </span>
        </div>

        <AdminTextEditForm entry={entry} />
      </section>
    </main>
  );
}
