"use client";

import { useEffect, useState } from "react";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon
} from "@/components/Icons";
import { MarkdownContent } from "@/components/MarkdownContent";
import { useToast } from "@/components/ToastProvider";
import { copyToClipboard } from "@/lib/clipboard";
import type { StoredFile } from "@/lib/db";
import { formatBytes, formatShortDate } from "@/lib/format";
import { getFileExtension, isTextFile } from "@/lib/text-files";

function getPreviewKind(file: StoredFile) {
  const mime = file.mimeType.toLowerCase();
  const ext = getFileExtension(file.fileName);

  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) {
    return "image";
  }
  if (mime.startsWith("audio/") || ["mp3", "wav", "ogg", "m4a"].includes(ext)) {
    return "audio";
  }
  if (mime.startsWith("video/") || ["mp4", "webm"].includes(ext)) {
    return "video";
  }
  if (isTextFile(file.fileName, file.mimeType)) return "text";
  return "unsupported";
}

export function FilePreviewModal({
  file,
  onClose
}: {
  file: StoredFile | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [loadedText, setLoadedText] = useState<{
    fileId: string;
    text: string | null;
  } | null>(null);
  const [copiedText, setCopiedText] = useState(false);

  const previewKind = file ? getPreviewKind(file) : "unsupported";
  const fileUrl = file ? `/api/files/${file.id}` : "";
  const loadingText = Boolean(
    file && previewKind === "text" && loadedText?.fileId !== file.id
  );
  const textContent =
    file && loadedText?.fileId === file.id ? loadedText.text : null;

  useEffect(() => {
    if (!file) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [file, onClose]);

  useEffect(() => {
    if (!file || previewKind !== "text") {
      return;
    }
    const targetId = file.id;
    let cancelled = false;

    fetch(`/api/files/${targetId}?raw=1`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed");
        return res.text();
      })
      .then((text) => {
        if (!cancelled) {
          setLoadedText({ fileId: targetId, text });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedText({ fileId: targetId, text: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [file, previewKind]);

  if (!file) return null;

  const ext = getFileExtension(file.fileName);
  const isMarkdown = ext === "md" || ext === "markdown";

  async function handleCopyText() {
    if (!textContent || !file) return;
    const ok = await copyToClipboard(textContent);
    if (ok) {
      setCopiedText(true);
      toast("Copied file text to clipboard");
      fetch("/api/analytics/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: file.id, type: "file" }),
        keepalive: true
      }).catch(() => undefined);
      window.setTimeout(() => setCopiedText(false), 1500);
    } else {
      toast("Could not access clipboard", "error");
    }
  }

  return (
    <div
      aria-labelledby="preview-modal-title"
      aria-modal="true"
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
    >
      <div
        className="modal-card preview-modal-card"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header preview-modal-header">
          <div className="preview-modal-heading">
            <h3 id="preview-modal-title">{file.title}</h3>
            <p className="muted">
              {file.fileName} &middot; {formatBytes(file.sizeBytes)} &middot;{" "}
              Saved {formatShortDate(file.createdAt)}
            </p>
          </div>
          <div className="preview-modal-actions">
            {previewKind === "text" && textContent !== null ? (
              <button
                className={copiedText ? "btn compact copied" : "btn compact primary"}
                onClick={handleCopyText}
                type="button"
              >
                {copiedText ? <CheckIcon /> : <CopyIcon />}
                <span>{copiedText ? "Copied" : "Copy text"}</span>
              </button>
            ) : null}
            <a className="btn compact" href={`/api/files/${file.id}?download=1`}>
              <DownloadIcon />
              <span>Download</span>
            </a>
            <button
              aria-label="Close preview"
              className="icon-btn compact-icon"
              onClick={onClose}
              type="button"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <div className="preview-modal-body">
          {previewKind === "pdf" ? (
            <iframe
              className="preview-frame"
              src={fileUrl}
              title={file.title}
            />
          ) : previewKind === "image" ? (
            <div className="preview-media-box">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt={file.title} className="preview-image" src={fileUrl} />
            </div>
          ) : previewKind === "audio" ? (
            <div className="preview-media-box">
              <audio className="preview-audio" controls src={fileUrl} />
            </div>
          ) : previewKind === "video" ? (
            <div className="preview-media-box">
              <video className="preview-video" controls src={fileUrl} />
            </div>
          ) : previewKind === "text" ? (
            loadingText ? (
              <div className="preview-skeleton">
                <span className="skeleton-line" style={{ width: "85%", height: 14 }} />
                <span className="skeleton-line" style={{ width: "70%", height: 14 }} />
                <span className="skeleton-line" style={{ width: "90%", height: 14 }} />
              </div>
            ) : textContent !== null ? (
              <div className="preview-text-box">
                {isMarkdown ? (
                  <MarkdownContent content={textContent} />
                ) : (
                  <MarkdownContent
                    content={`\`\`\`${ext || "txt"}\n${textContent}\n\`\`\``}
                  />
                )}
              </div>
            ) : (
              <div className="empty">
                <FileIcon className="empty-icon" />
                <strong>Unable to preview text</strong>
                <span>Download the file to inspect its contents.</span>
              </div>
            )
          ) : (
            <div className="empty">
              <FileIcon className="empty-icon" />
              <strong>Preview not supported for .{ext || "file"}</strong>
              <span>Download this file to open it on your device.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
