import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { updateTextAction } from "@/app/actions";
import { CopyTextButton } from "@/components/CopyTextButton";
import { DataNotice } from "@/components/DataNotice";
import { EditIcon, EyeIcon, TextIcon } from "@/components/Icons";
import { SetupNotice } from "@/components/SetupNotice";
import { SubmitButton } from "@/components/SubmitButton";
import { isAdmin } from "@/lib/auth";
import { getMissingConfig } from "@/lib/config";
import { getTextEntry, isValidUuid } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { countWordsAndLines } from "@/lib/text-files";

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

  const { updated, error } = await searchParams;
  const entry = await getTextEntry(id).catch(() => undefined);

  if (entry === undefined) {
    return <DataNotice />;
  }

  if (!entry) {
    notFound();
  }

  const stats = countWordsAndLines(entry.content);

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Edit Text</h1>
            <p>Saved {formatDate(entry.createdAt)}</p>
          </div>
        </div>
        <nav className="nav">
          <Link className="btn compact" href="/admin">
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
            Text updated successfully.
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
            <h3>Refine saved text</h3>
          </div>
        </div>

        <p className="muted">
          {stats.words.toLocaleString()} words &middot; {stats.characters.toLocaleString()} characters
        </p>

        <form action={updateTextAction} className="form">
          <input name="id" type="hidden" value={entry.id} />
          <label className="field">
            <span>Headline</span>
            <input
              className="input"
              defaultValue={entry.title}
              name="title"
              required
              type="text"
            />
          </label>
          <label className="field">
            <span>Text</span>
            <textarea
              className="textarea"
              defaultValue={entry.content}
              name="content"
              required
            />
          </label>
          <div className="form-actions">
            <SubmitButton pendingLabel="Saving...">
              <TextIcon />
              Save Changes
            </SubmitButton>
            <Link className="btn" href="/admin">
              Back to Admin
            </Link>
          </div>
        </form>
      </section>
    </main>
  );
}
