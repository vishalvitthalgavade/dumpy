"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { BackToShelfButton } from "@/components/BackToShelfButton";
import { EyeIcon, TextIcon } from "@/components/Icons";
import { TextReader } from "@/components/TextReader";
import {
  PENDING_NOTE_STORAGE_KEY,
  type PendingNotePayload
} from "@/components/TextShelf";
import { formatShortDate } from "@/lib/format";

let cachedRaw: string | null = null;
let cachedParsed: PendingNotePayload | null = null;

function readPendingNote(id: string | undefined): PendingNotePayload | null {
  if (typeof window === "undefined" || !id) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(PENDING_NOTE_STORAGE_KEY);
    if (!raw) return null;
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedParsed = JSON.parse(raw) as PendingNotePayload;
    }
    return cachedParsed?.id === id ? cachedParsed : null;
  } catch {
    return null;
  }
}

export default function ReaderLoading() {
  const params = useParams<{ id?: string }>();
  const id = typeof params?.id === "string" ? params.id : undefined;

  const pendingNote = useSyncExternalStore(
    () => () => undefined,
    () => readPendingNote(id),
    () => null
  );

  if (pendingNote) {
    const safeName = `${pendingNote.title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/\s+/g, "-").slice(0, 60) || "note"}.txt`;
    const lineCount = pendingNote.content.split(/\r\n|\r|\n/).length;

    return (
      <main className="shell">
        <header className="topbar">
          <div className="brand">
            <div className="mark">D</div>
            <div>
              <h1>Dumpyard</h1>
              <p>{formatShortDate(pendingNote.createdAt)}</p>
            </div>
          </div>
          <nav className="nav">
            <BackToShelfButton className="btn" />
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
            <span>{formatShortDate(pendingNote.createdAt)}</span>
            <span>{lineCount.toLocaleString()} lines</span>
            <span>
              <EyeIcon /> {pendingNote.views} views
            </span>
          </div>
          <h2>{pendingNote.title}</h2>
          <TextReader
            content={pendingNote.content}
            downloadFileName={safeName}
          />
        </article>
      </main>
    );
  }

  return (
    <main className="shell" aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading content...</p>
      <div className="topbar" style={{ height: 68 }}>
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <span className="skeleton-line" style={{ display: "block", width: 120, height: 18 }} />
          </div>
        </div>
      </div>

      <article className="text-document">
        <span className="skeleton-line" style={{ display: "block", width: 220, height: 18, marginBottom: 18 }} />
        <span className="skeleton-line" style={{ display: "block", width: "65%", height: 38, marginBottom: 22 }} />
        <div className="reader-toolbar" style={{ minHeight: 58, marginBottom: 16 }} />
        <div className="reader-body" style={{ minHeight: 280 }}>
          <span className="skeleton-line" style={{ display: "block", width: "92%", height: 14, marginBottom: 12 }} />
          <span className="skeleton-line" style={{ display: "block", width: "84%", height: 14, marginBottom: 12 }} />
          <span className="skeleton-line" style={{ display: "block", width: "76%", height: 14, marginBottom: 12 }} />
          <span className="skeleton-line" style={{ display: "block", width: "60%", height: 14 }} />
        </div>
      </article>
    </main>
  );
}
