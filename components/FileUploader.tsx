"use client";

import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CloseIcon, UploadIcon } from "@/components/Icons";
import type { StoredFile } from "@/lib/db";
import { formatBytes } from "@/lib/format";

const BLOB_MAX_FILE_SIZE = 200 * 1024 * 1024;
const DB_MAX_FILE_SIZE = 10 * 1024 * 1024;

function uploadTitle(fileName: string) {
  const lastDot = fileName.lastIndexOf(".");
  return lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
}

function uploadViaServer(
  file: File,
  title: string,
  onProgress: (percentage: number) => void,
  registerAbort: (abort: () => void) => void
) {
  return new Promise<{ id: string; file?: StoredFile }>((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("title", title);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/files/upload");
    xhr.timeout = 120000;

    registerAbort(() => xhr.abort());

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}") as {
          id?: string;
          file?: StoredFile;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.id) {
          onProgress(100);
          resolve({ id: data.id, file: data.file });
        } else {
          reject(new Error(data.error || "Upload failed. Please try again."));
        }
      } catch {
        reject(new Error("Upload failed with an unexpected server response."));
      }
    };

    xhr.onabort = () => reject(new Error("Upload cancelled."));
    xhr.ontimeout = () => reject(new Error("Upload timed out. Please try again."));
    xhr.onerror = () => reject(new Error("Network error while uploading file."));
    xhr.send(formData);
  });
}

export function FileUploader({
  storageReady,
  onUploaded
}: {
  storageReady: boolean;
  onUploaded?: (file: StoredFile) => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortUploadRef = useRef<(() => void) | null>(null);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  const maxSize = storageReady ? BLOB_MAX_FILE_SIZE : DB_MAX_FILE_SIZE;
  const maxSizeLabel = storageReady ? "200 MB" : "10 MB";

  function clearSelectedFile() {
    if (inputRef.current) inputRef.current.value = "";
    setFile(null);
  }

  function selectFile(nextFile: File | null) {
    setMessage("");
    setError(false);

    if (!nextFile) {
      setFile(null);
      return;
    }

    if (nextFile.size <= 0) {
      setError(true);
      setMessage("This file is empty. Choose a non-empty file.");
      clearSelectedFile();
      return;
    }

    if (nextFile.size > maxSize) {
      setError(true);
      setMessage(
        `This file is larger than ${maxSizeLabel}. Choose a smaller file to continue.`
      );
      clearSelectedFile();
      return;
    }

    setFile(nextFile);
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    if (busy) return;
    const dropped = event.dataTransfer.files?.[0] ?? null;
    if (dropped) {
      selectFile(dropped);
    }
  }

  function handleCancelUpload() {
    abortUploadRef.current?.();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;

    if (file.size > maxSize) {
      setError(true);
      setMessage(`Files must be ${maxSizeLabel} or smaller.`);
      return;
    }

    const resolvedTitle = title.trim() || uploadTitle(file.name);
    const controller = new AbortController();
    abortUploadRef.current = () => controller.abort();

    setBusy(true);
    setProgress(0);
    setMessage("Preparing upload…");
    setError(false);

    try {
      let uploadedFile: StoredFile | undefined;

      if (storageReady) {
        const blob = await upload(file.name, file, {
          access: "public",
          handleUploadUrl: "/api/blob/upload",
          multipart: file.size > 4 * 1024 * 1024,
          abortSignal: controller.signal,
          onUploadProgress: ({ percentage }) => {
            setProgress(percentage);
            setMessage(`Uploading ${Math.round(percentage)}%`);
          }
        });

        setMessage("Saving file details…");
        const response = await fetch("/api/blob/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            url: blob.url,
            fileName: file.name,
            title: resolvedTitle
          })
        });
        const result = (await response.json()) as {
          error?: string;
          file?: StoredFile;
        };
        if (!response.ok) {
          throw new Error(
            result.error || "The file uploaded but could not be added to the shelf."
          );
        }
        uploadedFile = result.file;
      } else {
        setMessage("Uploading file…");
        const result = await uploadViaServer(
          file,
          resolvedTitle,
          (percentage) => {
            setProgress(percentage);
            setMessage(`Uploading ${Math.round(percentage)}%`);
          },
          (abortXhr) => {
            abortUploadRef.current = abortXhr;
          }
        );
        uploadedFile = result.file;
      }

      if (uploadedFile && onUploaded) {
        onUploaded(uploadedFile);
      }

      clearSelectedFile();
      setTitle("");
      setProgress(null);
      setMessage("zala re uploading");
      router.refresh();
    } catch (uploadError) {
      const cancelled =
        uploadError instanceof Error &&
        (uploadError.name === "AbortError" ||
          uploadError.message === "Upload cancelled.");
      setError(!cancelled);
      setMessage(
        cancelled
          ? "Upload cancelled."
          : uploadError instanceof Error
            ? uploadError.message
            : "Upload failed. Please try again."
      );
    } finally {
      abortUploadRef.current = null;
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>
          Title <em>(optional)</em>
        </span>
        <input
          className="input"
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={file ? uploadTitle(file.name) : "Use the filename by default"}
          value={title}
        />
      </label>

      <label
        className={dragging ? "dropzone is-dragging" : "dropzone"}
        onDragLeave={(event) => {
          event.preventDefault();
          setDragging(false);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDrop={handleDrop}
      >
        <UploadIcon className="empty-icon" />
        <strong>
          {file
            ? "File ready to upload"
            : dragging
              ? "Drop file here"
              : "Tap or drag a file to add"}
        </strong>
        <span>
          {file
            ? `${file.name} (${formatBytes(file.size)})`
            : `Documents, text, code, images, audio, video, or archives up to ${maxSizeLabel}`}
        </span>
        <input
          accept="*/*"
          className="file-input"
          disabled={busy}
          onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
          ref={inputRef}
          type="file"
        />
      </label>

      {file && !busy ? (
        <div className="selected-file-bar">
          <span className="selected-file-name">
            {file.name} &middot; {formatBytes(file.size)}
          </span>
          <button
            aria-label="Clear selected file"
            className="btn compact ghost"
            onClick={clearSelectedFile}
            type="button"
          >
            <CloseIcon />
            Clear
          </button>
        </div>
      ) : null}

      {!storageReady ? (
        <p className="storage-mode-hint">
          Using direct database storage (up to 10 MB per file). Connect Vercel Blob anytime for 200 MB uploads.
        </p>
      ) : null}

      {busy ? (
        <div className="upload-progress" aria-live="polite">
          <div className="upload-progress-label">
            <span>{message}</span>
            <strong>{Math.round(progress ?? 0)}%</strong>
          </div>
          <progress max="100" value={progress ?? 0} />
        </div>
      ) : null}

      {message && !busy ? (
        <p className={error ? "toast error" : "toast"} role={error ? "alert" : "status"}>
          {message}
        </p>
      ) : null}

      <div className="upload-actions-row">
        <button className="btn primary" disabled={busy || !file} type="submit">
          {busy ? "Uploading…" : "Upload file"}
        </button>
        {busy ? (
          <button
            className="btn danger"
            onClick={handleCancelUpload}
            type="button"
          >
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
