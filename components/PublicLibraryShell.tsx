"use client";

import Link from "next/link";
import { useState } from "react";
import { FilePreviewModal } from "@/components/FilePreviewModal";
import {
  FileIcon,
  MenuIcon,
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
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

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

        <div className="topbar-right">
          <button
            aria-label="Toggle navigation menu"
            className="icon-btn mobile-nav-toggle"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            type="button"
          >
            <MenuIcon />
          </button>
        </div>

        <nav
          aria-label="Main navigation"
          className={`nav public-nav ${mobileNavOpen ? "is-open" : ""}`}
        >
          <a
            className="nav-link"
            href="#files"
            onClick={() => setMobileNavOpen(false)}
          >
            Files
          </a>
          <a
            className="nav-link"
            href="#texts"
            onClick={() => setMobileNavOpen(false)}
          >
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

      <div className="grid">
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
