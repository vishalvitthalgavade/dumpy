"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon
} from "@/components/Icons";
import { useToast } from "@/components/ToastProvider";
import { copyToClipboard, downloadTextAsFile } from "@/lib/clipboard";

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
  resourceId,
  resourceType = "note",
  content,
  downloadFileName,
  downloadHref,
  defaultMono = false
}: {
  resourceId?: string;
  resourceType?: "note" | "file";
  content: string;
  downloadFileName: string;
  downloadHref?: string;
  defaultMono?: boolean;
}) {
  const { toast } = useToast();
  const fontSize = useSyncExternalStore(
    subscribeReaderSize,
    getReaderSizeSnapshot,
    () => "md" as FontSize
  );
  const [mono, setMono] = useState(defaultMono);
  const [showLines, setShowLines] = useState(defaultMono);
  const [textCopied, setTextCopied] = useState(false);

  useEffect(() => {
    if (!textCopied) return;
    const timer = window.setTimeout(() => setTextCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [textCopied]);

  function updateFontSize(next: FontSize) {
    try {
      window.localStorage.setItem(READER_SIZE_KEY, next);
      readerListeners.forEach((listener) => listener());
    } catch {
      // Ignore storage errors
    }
  }

  async function handleCopyText() {
    const ok = await copyToClipboard(content);
    if (ok) {
      setTextCopied(true);
      toast("Copied full text to clipboard");
      if (resourceId) {
        fetch("/api/analytics/copy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: resourceId, type: resourceType }),
          keepalive: true
        }).catch(() => undefined);
      }
    } else {
      toast("Could not access clipboard", "error");
    }
  }

  const lines = useMemo(() => content.split(/\r\n|\r|\n/), [content]);
  const baseName = downloadFileName.replace(/\.(txt|md)$/i, "") || "note";

  return (
    <div className="reader-shell">
      <div className="document-toolbar reader-toolbar">
        <div className="reader-primary-actions">
          <button
            className={textCopied ? "btn primary copied" : "btn primary"}
            onClick={handleCopyText}
            type="button"
          >
            {textCopied ? <CheckIcon /> : <CopyIcon />}
            <span>{textCopied ? "Copied!" : "Copy full text"}</span>
          </button>

          {downloadHref ? (
            <a className="btn" href={downloadHref}>
              <DownloadIcon />
              Download
            </a>
          ) : (
            <button
              className="btn"
              onClick={() => downloadTextAsFile(`${baseName}.txt`, content)}
              type="button"
            >
              <DownloadIcon />
              Download .txt
            </button>
          )}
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
        </div>
      </div>

      {showLines ? (
        <div
          className={`note-body reader-body size-${fontSize} ${mono ? "is-mono" : ""} is-wrap has-lines`}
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
          className={`note-body reader-body size-${fontSize} ${mono ? "is-mono" : ""} is-wrap`}
        >
          {content}
        </div>
      )}
    </div>
  );
}
