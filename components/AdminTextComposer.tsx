"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { createTextStateAction, type ActionFeedbackState } from "@/app/actions";
import { UploadIcon } from "@/components/Icons";
import { useToast } from "@/components/ToastProvider";
import type { NoteStatus, TextEntry } from "@/lib/db";
import { countWordsAndLines } from "@/lib/text-files";

function titleFromFileName(fileName: string) {
  const lastDot = fileName.lastIndexOf(".");
  return lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
}

export function AdminTextComposer({
  onCreated
}: {
  onCreated?: (entry: TextEntry) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [state, setState] = useState<ActionFeedbackState>({ ok: false });
  const [isPending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [importError, setImportError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stats = useMemo(() => countWordsAndLines(content), [content]);

  async function handleImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    setImportError("");
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > 1024 * 1024) {
      setImportError(
        "Text import is limited to 1 MB. Use File Upload for larger files."
      );
      event.target.value = "";
      return;
    }

    try {
      const text = await file.text();
      if (!title.trim()) {
        setTitle(titleFromFileName(file.name));
      }
      setContent(text);
    } catch {
      setImportError("Could not read that file as text.");
    } finally {
      event.target.value = "";
    }
  }

  function submitWithStatus(status: NoteStatus) {
    if (isPending) return;
    setImportError("");

    const formData = new FormData();
    formData.set("title", title);
    formData.set("status", status);
    formData.set("content", content);

    startTransition(async () => {
      const result = await createTextStateAction(state, formData);
      setState(result);
      if (result.ok) {
        setTitle("");
        setContent("");
        toast(result.message || "zala re uploading", "success");
        if (result.entry && onCreated) {
          onCreated(result.entry);
        }
        router.refresh();
      } else if (result.error) {
        toast(result.error, "error");
      }
    });
  }

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        submitWithStatus("published");
      }}
    >
      {state.error ? (
        <p className="toast error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok && state.message ? (
        <p className="toast" role="status">
          {state.message}
        </p>
      ) : null}
      {importError ? (
        <p className="toast error" role="alert">
          {importError}
        </p>
      ) : null}

      <label className="field">
        <span>Headline</span>
        <input
          className="input"
          disabled={isPending}
          name="title"
          onChange={(event) => setTitle(event.target.value)}
          placeholder="DSA Unit 3 Important Questions"
          required
          type="text"
          value={title}
        />
      </label>

      <div className="field">
        <div className="editor-header-bar">
          <span>Text</span>
          <div className="editor-header-controls">
            <label className="btn compact" style={{ cursor: "pointer" }}>
              <UploadIcon />
              Load .txt file
              <input
                accept=".txt,.json,.csv,.log,.js,.ts,.py,.sql,text/*"
                className="file-input-hidden"
                disabled={isPending}
                onChange={handleImportFile}
                ref={fileInputRef}
                type="file"
              />
            </label>
          </div>
        </div>

        <textarea
          className="textarea editor-textarea"
          disabled={isPending}
          name="content"
          onChange={(event) => setContent(event.target.value)}
          placeholder="Write or paste note text here..."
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
        <button className="btn primary" disabled={isPending} type="submit">
          {isPending ? "Saving..." : "Publish Note"}
        </button>
        <button
          className="btn"
          disabled={isPending || !title.trim() || !content.trim()}
          onClick={() => submitWithStatus("draft")}
          type="button"
        >
          Save as Draft
        </button>
      </div>
    </form>
  );
}
