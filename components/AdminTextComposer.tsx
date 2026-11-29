"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { createTextStateAction, type ActionFeedbackState } from "@/app/actions";
import { UploadIcon } from "@/components/Icons";
import type { TextEntry } from "@/lib/db";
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

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;

    const formData = new FormData(event.currentTarget);
    setImportError("");

    startTransition(async () => {
      const next = await createTextStateAction(state, formData);
      setState(next);
      if (next.ok) {
        if (next.entry && onCreated) {
          onCreated(next.entry);
        }
        setTitle("");
        setContent("");
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
        router.refresh();
      }
    });
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      <div className="composer-tools">
        <span className="composer-stats">
          {stats.words} words &middot; {stats.characters} chars
        </span>
        <label className="btn compact ghost import-text-btn">
          <UploadIcon />
          <span>Load .txt / .md</span>
          <input
            accept=".txt,.md,.markdown,.json,.csv,.log,.js,.ts,.tsx,.jsx,.py,.html,.css,.xml,.yaml,.yml,.sql,.sh,.ini,.cfg,.env,text/*"
            className="sr-only"
            disabled={isPending}
            onChange={handleImportFile}
            ref={fileInputRef}
            type="file"
          />
        </label>
      </div>

      <label className="field">
        <span>Headline</span>
        <input
          className="input"
          disabled={isPending}
          name="title"
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Give this note a clear title"
          required
          value={title}
        />
      </label>

      <label className="field">
        <span>Text</span>
        <textarea
          className="textarea"
          disabled={isPending}
          name="content"
          onChange={(event) => setContent(event.target.value)}
          placeholder="Paste notes, snippets, commands, or text here…"
          required
          value={content}
        />
      </label>

      {importError ? (
        <p className="toast error" role="alert">
          {importError}
        </p>
      ) : null}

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

      <button className="btn primary" disabled={isPending} type="submit">
        {isPending ? <span className="button-skeleton" /> : null}
        {isPending ? "Saving…" : "Save note"}
      </button>
    </form>
  );
}
