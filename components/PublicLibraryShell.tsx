"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  SHELF_RESTORE_KEY,
  SHELF_SCROLL_KEY
} from "@/components/BackToShelfButton";
import { FilePreviewModal } from "@/components/FilePreviewModal";
import {
  FileIcon,
  SparkIcon,
  TextIcon
} from "@/components/Icons";
import { PublicShelf } from "@/components/PublicShelf";
import { TextShelf } from "@/components/TextShelf";
import type { ContentAnalytics } from "@/lib/analytics";
import type { SiteSettings, StoredFile, TextEntry } from "@/lib/db";

export function PublicLibraryShell({
  files,
  notes,
  settings,
  fileAnalytics,
  textAnalytics
}: {
  files: StoredFile[];
  notes: TextEntry[];
  settings: SiteSettings;
  fileAnalytics: Record<string, ContentAnalytics>;
  textAnalytics: Record<string, ContentAnalytics>;
}) {
  const [previewFile, setPreviewFile] = useState<StoredFile | null>(null);

  useEffect(() => {
    try {
      const shouldRestore =
        window.sessionStorage.getItem(SHELF_RESTORE_KEY) === "1";
      if (!shouldRestore) return;
      window.sessionStorage.removeItem(SHELF_RESTORE_KEY);
      const raw = window.sessionStorage.getItem(SHELF_SCROLL_KEY);
      const y = raw ? Number(raw) : NaN;
      if (Number.isFinite(y) && y >= 0) {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
        });
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const saveScrollPosition = () => {
    try {
      window.sessionStorage.setItem(SHELF_SCROLL_KEY, String(window.scrollY));
    } catch {
      // ignore storage errors
    }
  };

  return (
    <>
      <header className="topbar saas-topbar">
        <div className="brand">
          <div className="mark">{settings.siteTitle.slice(0, 1).toUpperCase() || "D"}</div>
          <div>
            <h1>{settings.siteTitle}</h1>
            <p>{settings.siteTagline}</p>
          </div>
        </div>

        <nav aria-label="Main navigation" className="nav public-nav">
          <a className="nav-link" href="#files">
            Files
          </a>
          <a className="nav-link" href="#texts">
            Notes
          </a>
          <Link
            className="btn compact primary"
            href="/admin"
            prefetch={false}
          >
            Admin
          </Link>
        </nav>
      </header>

      <section className="hero saas-hero">
        <div className="hero-content">
          <div className="eyebrow">
            <SparkIcon />
            {settings.heroEyebrow}
          </div>
          <h2>{settings.heroHeading}</h2>
          <p>{settings.heroDescription}</p>
          <div className="hero-actions">
            <a className="btn primary" href="#files">
              <FileIcon />
              Browse files
            </a>
            <a className="btn" href="#texts">
              <TextIcon />
              Read notes
            </a>
          </div>
        </div>

        <div className="hero-stats-grid">
          <div className="stat-card">
            <span>
              <FileIcon /> Files available
            </span>
            <strong>{files.length}</strong>
          </div>
          <div className="stat-card">
            <span>
              <TextIcon /> Text available
            </span>
            <strong>{notes.length}</strong>
          </div>
        </div>
      </section>

      <nav className="quick-jump-bar mobile-only-jump" aria-label="Jump to section">
        <a className="jump-pill" href="#files">
          Files ({files.length})
        </a>
        <a className="jump-pill" href="#texts">
          Notes ({notes.length})
        </a>
      </nav>

      <div
        className="grid"
        onClickCapture={saveScrollPosition}
        onPointerDownCapture={saveScrollPosition}
      >
        <div id="files">
          <PublicShelf
            analyticsById={fileAnalytics}
            onPreviewFile={(file) => setPreviewFile(file)}
            pdfs={files}
          />
        </div>
        <div id="texts">
          <TextShelf
            analyticsById={textAnalytics}
            entries={notes}
          />
        </div>
      </div>

      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
      />
    </>
  );
}
