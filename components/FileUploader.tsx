"use client";

import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CloseIcon, UploadIcon } from "@/components/Icons";
import { useToast } from "@/components/ToastProvider";
import type { StoredFile } from "@/lib/db";
import { formatBytes } from "@/lib/format";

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

type QueueItem = {
  key: string;
  file: File;
  status: "queued" | "uploading" | "done" | "error";
  progress: number;
  error?: string;
};

export function FileUploader({
  storageReady,
  maxUploadMb,
  allowedExtensions,
  onUploaded
}: {
  storageReady: boolean;
  maxUploadMb: number;
  allowedExtensions: string[];
  onUploaded?: (file: StoredFile) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortUploadRef = useRef<(() => void) | null>(null);
  const [title, setTitle] = useState("");
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  const effectiveMaxMb = storageReady
    ? Math.max(1, maxUploadMb)
    : Math.min(10, Math.max(1, maxUploadMb));
  const maxSize = effectiveMaxMb * 1024 * 1024;
  const maxSizeLabel = `${effectiveMaxMb} MB`;

  function validateClientFile(candidate: File): string | null {
    if (candidate.size <= 0) {
      return `"${candidate.name}" is empty.`;
    }
    if (candidate.size > maxSize) {
      return `"${candidate.name}" exceeds ${maxSizeLabel}.`;
    }
    if (allowedExtensions.length > 0 && !allowedExtensions.includes("*")) {
      const dot = candidate.name.lastIndexOf(".");
      const ext = dot >= 0 ? candidate.name.slice(dot + 1).toLowerCase() : "";
      if (!ext || !allowedExtensions.includes(ext)) {
        return `"${candidate.name}" extension is not in the allowed list.`;
      }
    }
    return null;
  }

  function addFilesToQueue(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setMessage("");
    setError(false);

    const incoming: QueueItem[] = [];
    const problems: string[] = [];

    for (const candidate of Array.from(fileList)) {
      const problem = validateClientFile(candidate);
      if (problem) {
        problems.push(problem);
        continue;
      }
      incoming.push({
        key: `${candidate.name}-${candidate.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: candidate,
        status: "queued",
        progress: 0
      });
    }

    if (problems.length > 0) {
      setError(true);
      setMessage(problems[0]);
    }

    if (incoming.length > 0) {
      setQueue((prev) => [...prev, ...incoming]);
    }

    if (inputRef.current) inputRef.current.value = "";
  }

  function removeQueuedItem(key: string) {
    if (busy) return;
    setQueue((prev) => prev.filter((item) => item.key !== key));
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    if (busy) return;
    addFilesToQueue(event.dataTransfer.files);
  }

  function handleCancelUpload() {
    abortUploadRef.current?.();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pending = queue.filter((q) => q.status === "queued" || q.status === "error");
    if (pending.length === 0 || busy) return;

    setBusy(true);
    setError(false);
    setMessage("");

    let uploadedCount = 0;
    let failedCount = 0;
    const singleFile = pending.length === 1;

    for (const item of pending) {
      setQueue((prev) =>
        prev.map((q) =>
          q.key === item.key ? { ...q, status: "uploading", progress: 4, error: undefined } : q
        )
      );

      const resolvedTitle =
        singleFile && title.trim() ? title.trim() : uploadTitle(item.file.name);

      try {
        let savedRecord: StoredFile | undefined;

        if (storageReady) {
          const controller = new AbortController();
          abortUploadRef.current = () => controller.abort();

          const blob = await upload(item.file.name, item.file, {
            access: "public",
            handleUploadUrl: "/api/blob/upload",
            multipart: item.file.size > 4 * 1024 * 1024,
            abortSignal: controller.signal,
            onUploadProgress: ({ percentage }) => {
              setQueue((prev) =>
                prev.map((q) =>
                  q.key === item.key
                    ? { ...q, progress: Math.max(5, Math.round(percentage)) }
                    : q
                )
              );
            }
          });

          const complete = await fetch("/api/blob/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              title: resolvedTitle,
              fileName: item.file.name,
              mimeType: item.file.type || "application/octet-stream",
              sizeBytes: item.file.size,
              blobUrl: blob.url
            })
          });

          if (!complete.ok) {
            const payload = (await complete.json().catch(() => null)) as {
              error?: string;
            } | null;
            throw new Error(payload?.error || "Could not register uploaded file.");
          }

          const payload = (await complete.json().catch(() => null)) as {
            id?: string;
            file?: StoredFile;
          } | null;
          savedRecord = payload?.file;
        } else {
          const result = await uploadViaServer(
            item.file,
            resolvedTitle,
            (pct) => {
              setQueue((prev) =>
                prev.map((q) =>
                  q.key === item.key ? { ...q, progress: pct } : q
                )
              );
            },
            (abort) => {
              abortUploadRef.current = abort;
            }
          );
          savedRecord = result.file;
        }

        uploadedCount += 1;
        setQueue((prev) =>
          prev.map((q) =>
            q.key === item.key ? { ...q, status: "done", progress: 100 } : q
          )
        );
        if (savedRecord && onUploaded) {
          onUploaded(savedRecord);
        }
      } catch (err) {
        failedCount += 1;
        const errMsg =
          err instanceof Error && err.name === "AbortError"
            ? "Upload cancelled."
            : err instanceof Error
              ? err.message
              : "Upload failed.";
        setQueue((prev) =>
          prev.map((q) =>
            q.key === item.key ? { ...q, status: "error", error: errMsg } : q
          )
        );
      }
    }

    abortUploadRef.current = null;
    setBusy(false);

    if (uploadedCount > 0 && failedCount === 0) {
      setTitle("");
      setQueue([]);
      setMessage("zala re uploading");
      toast("zala re uploading", "success");
      router.refresh();
    } else if (uploadedCount > 0) {
      setError(true);
      setMessage(
        `${uploadedCount} uploaded, ${failedCount} failed. Review the queue below.`
      );
      toast(`${uploadedCount} uploaded, ${failedCount} failed.`, "error");
      router.refresh();
    } else {
      setError(true);
      setMessage("Could not upload queued files.");
      toast("Could not upload queued files.", "error");
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      {message ? (
        <p className={`toast ${error ? "error" : ""}`} role="status">
          {message}
        </p>
      ) : null}

      <label className="field">
        <span>Title (optional for single upload)</span>
        <input
          className="input"
          disabled={busy}
          name="title"
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Uses filename automatically if left blank"
          type="text"
          value={title}
        />
      </label>

      <label
        className={`dropzone ${dragging ? "dragging" : ""} ${busy ? "disabled" : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDrop={handleDrop}
      >
        <input
          className="file-input-hidden"
          disabled={busy}
          multiple
          onChange={(event) => addFilesToQueue(event.target.files)}
          ref={inputRef}
          type="file"
        />
        <span className="dropzone-icon">
          <UploadIcon />
        </span>
        <span className="dropzone-copy">
          <strong>Drop files here or click to select multiple</strong>
          <span>
            Max {maxSizeLabel} per file &middot;{" "}
            {storageReady ? "Vercel Blob Storage" : "PostgreSQL Direct Storage"}
          </span>
        </span>
      </label>

      {queue.length > 0 ? (
        <div className="upload-queue">
          {queue.map((item) => (
            <div className="upload-queue-item" key={item.key}>
              <div className="upload-queue-row">
                <div className="upload-queue-info">
                  <strong>{item.file.name}</strong>
                  <span>{formatBytes(item.file.size)}</span>
                  {item.error ? (
                    <span className="queue-error">{item.error}</span>
                  ) : null}
                </div>
                {!busy ? (
                  <button
                    aria-label={`Remove ${item.file.name}`}
                    className="icon-btn"
                    onClick={() => removeQueuedItem(item.key)}
                    type="button"
                  >
                    <CloseIcon />
                  </button>
                ) : (
                  <span className="muted small">
                    {item.status === "done"
                      ? "Done"
                      : item.status === "uploading"
                        ? `${item.progress}%`
                        : item.status}
                  </span>
                )}
              </div>
              {item.status === "uploading" || item.status === "done" ? (
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${item.progress}%` }}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="form-actions">
        <button
          className="btn primary"
          disabled={
            busy ||
            queue.filter((q) => q.status === "queued" || q.status === "error")
              .length === 0
          }
          type="submit"
        >
          <UploadIcon />
          {busy
            ? "Uploading..."
            : `Upload ${queue.filter((q) => q.status !== "done").length || ""} File${queue.filter((q) => q.status !== "done").length === 1 ? "" : "s"}`}
        </button>

        {busy ? (
          <button className="btn" onClick={handleCancelUpload} type="button">
            Cancel Current
          </button>
        ) : queue.length > 0 ? (
          <button
            className="btn"
            onClick={() => setQueue([])}
            type="button"
          >
            Clear Queue
          </button>
        ) : null}
      </div>
    </form>
  );
}
