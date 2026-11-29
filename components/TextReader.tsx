"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CopyTextButton } from "@/components/CopyTextButton";
import { CheckIcon, CopyIcon, DownloadIcon } from "@/components/Icons";
import { copyToClipboard, downloadTextAsFile } from "@/lib/clipboard";
import { countWordsAndLines } from "@/lib/text-files";

type FontSize = "sm" | "md" | "lg";

const READER_SIZE_KEY = "dumpyard-reader-size";
const readerListeners = new Set<() => void>();

function subscribeReaderSize(callback: () => void) {
  readerListeners.add(callback);
  const onStorage = (event: StorageEvent) => {
    if (event.key === READER_SIZE_KEY) callback();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    readerListeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function getReaderSizeSnapshot(): FontSize {
  try {
    const saved = window.localStorage.getItem(READER_SIZE_KEY);
    if (saved === "sm" || saved === "md" || saved === "lg") {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return "md";
}

export function TextReader({
  content,
  downloadFileName,
  downloadHref,
  defaultMono = false,
  sharePath,
  showDetailedStats = false
}: {
  content: string;
  downloadFileName: string;
  downloadHref?: string;
  defaultMono?: boolean;
  sharePath: string;
  showDetailedStats?: boolean;
}) {
  const fontSize = useSyncExternalStore(
    subscribeReaderSize,
    getReaderSizeSnapshot,
    () => "md" as FontSize
  );
  const [mono, setMono] = useState(defaultMono);
  const [wrap, setWrap] = useState(true);
  const [showLines, setShowLines] = useState(defaultMono);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    if (!linkCopied) return;
    const timer = window.setTimeout(() => setLinkCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [linkCopied]);

  function updateFontSize(next: FontSize) {
    try {
      window.localStorage.setItem(READER_SIZE_KEY, next);
      readerListeners.forEach((listener) => listener());
    } catch {
      // Ignore storage errors
    }
  }

  async function handleCopyLink() {
    const ok = await copyToClipboard(`${window.location.origin}${sharePath}`);
    if (ok) {
      setLinkCopied(true);
    }
  }

  const stats = useMemo(() => countWordsAndLines(content), [content]);
  const lines = useMemo(() => content.split(/\r\n|\r|\n/), [content]);

  return (
    <div className="reader-shell">
      {showDetailedStats ? (
        <div className="reader-stats" aria-label="Text statistics">
          <span>{stats.words.toLocaleString()} words</span>
          <span aria-hidden="true">•</span>
          <span>{stats.lines.toLocaleString()} lines</span>
          <span aria-hidden="true">•</span>
          <span>{stats.characters.toLocaleString()} chars</span>
          <span aria-hidden="true">•</span>
          <span>~{stats.readingMinutes} min read</span>
        </div>
      ) : null}

      <div className="document-toolbar reader-toolbar">
        <div className="reader-primary-actions">
          <CopyTextButton
            className="btn primary"
            content={content}
            copiedLabel="Copied text!"
            label="Copy full text"
            showLabel
          />
          {downloadHref ? (
            <a className="btn" href={downloadHref}>
              <DownloadIcon />
              Download
            </a>
          ) : (
            <button
              className="btn"
              onClick={() => downloadTextAsFile(downloadFileName, content)}
              type="button"
            >
              <DownloadIcon />
              Save .txt
            </button>
          )}
          <button
            className={linkCopied ? "btn copied" : "btn"}
            onClick={handleCopyLink}
            type="button"
          >
            {linkCopied ? <CheckIcon /> : <CopyIcon />}
            <span>{linkCopied ? "Link copied" : "Copy link"}</span>
          </button>
        </div>

        <div className="reader-controls" role="group" aria-label="Reading options">
          <div className="segmented-control" role="group" aria-label="Text size">
            {(
              [
                ["sm", "A-"],
                ["md", "A"],
                ["lg", "A+"]
              ] as const
            ).map(([key, label]) => (
              <button
                aria-pressed={fontSize === key}
                className={fontSize === key ? "seg-btn active" : "seg-btn"}
                key={key}
                onClick={() => updateFontSize(key)}
                title={`Text size ${label}`}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>

          <button
            aria-pressed={mono}
            className={mono ? "btn compact active-pill" : "btn compact"}
            onClick={() => setMono((prev) => !prev)}
            type="button"
          >
            {mono ? "Mono" : "Sans"}
          </button>

          <button
            aria-pressed={showLines}
            className={showLines ? "btn compact active-pill" : "btn compact"}
            onClick={() => setShowLines((prev) => !prev)}
            type="button"
          >
            Lines
          </button>

          <button
            aria-pressed={wrap}
            className={wrap ? "btn compact active-pill" : "btn compact"}
            onClick={() => setWrap((prev) => !prev)}
            type="button"
          >
            {wrap ? "Wrap" : "No wrap"}
          </button>
        </div>
      </div>

      {showLines ? (
        <div
          className={`note-body reader-body size-${fontSize} ${mono ? "is-mono" : ""} ${wrap ? "is-wrap" : "is-nowrap"} has-lines`}
        >
          {lines.map((line, index) => (
            <div className="reader-line" key={index}>
              <span className="line-num" aria-hidden="true">
                {index + 1}
              </span>
              <span className="line-text">{line.length > 0 ? line : " "}</span>
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`note-body reader-body size-${fontSize} ${mono ? "is-mono" : ""} ${wrap ? "is-wrap" : "is-nowrap"}`}
        >
          {content}
        </div>
      )}
    </div>
  );
}
