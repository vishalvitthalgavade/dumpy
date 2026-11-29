"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { updateTextAction } from "@/app/actions";
import { DownloadIcon, TextIcon } from "@/components/Icons";
import { SubmitButton } from "@/components/SubmitButton";
import { downloadTextAsFile } from "@/lib/clipboard";
import type { TextEntry } from "@/lib/db";
import { countWordsAndLines } from "@/lib/text-files";

export function AdminTextEditForm({
  entry
}: {
  entry: TextEntry;
}) {
  const [content, setContent] = useState(entry.content);
  const stats = useMemo(() => countWordsAndLines(content), [content]);

  const baseName =
    entry.title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "note";

  return (
    <form action={updateTextAction} className="form">
      <input name="id" type="hidden" value={entry.id} />

      <div className="form-grid-2">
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
          <span>Status</span>
          <select className="input" defaultValue={entry.status} name="status">
            <option value="published">Published (Public)</option>
            <option value="draft">Draft (Admin only)</option>
          </select>
        </label>
      </div>

      <div className="field">
        <span>Text</span>
        <textarea
          className="textarea editor-textarea"
          name="content"
          onChange={(event) => setContent(event.target.value)}
          required
          value={content}
        />

        <div className="editor-stats-row">
          <span>{stats.words.toLocaleString()} words</span>
          <span>{stats.characters.toLocaleString()} chars</span>
          <span>{stats.lines.toLocaleString()} lines</span>
          <span>~{stats.readingMinutes} min read</span>
        </div>
      </div>

      <div className="form-actions">
        <SubmitButton pendingLabel="Saving...">
          <TextIcon />
          Save Changes
        </SubmitButton>
        <button
          className="btn"
          onClick={() => downloadTextAsFile(`${baseName}.txt`, content)}
          type="button"
        >
          <DownloadIcon />
          Export .txt
        </button>
        <Link className="btn" href="/admin?section=notes">
          Back to Admin
        </Link>
      </div>
    </form>
  );
}
