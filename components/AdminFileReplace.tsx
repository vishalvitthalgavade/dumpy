"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { UploadIcon } from "@/components/Icons";
import { useToast } from "@/components/ToastProvider";

export function AdminFileReplace({
  fileId,
  currentFileName
}: {
  fileId: string;
  currentFileName: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState(false);
  const [selectedName, setSelectedName] = useState("");
  const [error, setError] = useState("");

  async function handleReplace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setError("Choose a replacement file first.");
      return;
    }

    setReplacing(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(`/api/files/${fileId}/replace`, {
        method: "POST",
        body: formData
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(payload?.error || "Could not replace this file.");
      }

      if (inputRef.current) inputRef.current.value = "";
      setSelectedName("");
      toast("File binary replaced successfully.", "success");
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not replace this file.";
      setError(message);
      toast(message, "error");
    } finally {
      setReplacing(false);
    }
  }

  return (
    <section className="panel edit-panel" style={{ marginTop: 18 }}>
      <div className="panel-heading">
        <div className="resource-icon file-type-icon">
          <UploadIcon />
        </div>
        <div>
          <p className="kicker">Replace Binary</p>
          <h3>Swap underlying file while keeping links & stats</h3>
        </div>
      </div>

      {error ? (
        <div className="toast error" role="alert">
          {error}
        </div>
      ) : null}

      <p className="muted" style={{ marginBottom: 14 }}>
        Current stored asset: <code>{currentFileName}</code>
      </p>

      <form className="form" onSubmit={handleReplace}>
        <label className="field">
          <span>Replacement File</span>
          <input
            className="input file-input"
            disabled={replacing}
            onChange={(event) => {
              const f = event.target.files?.[0];
              setSelectedName(f ? f.name : "");
              setError("");
            }}
            ref={inputRef}
            required
            type="file"
          />
        </label>
        {selectedName ? (
          <p className="muted small">Ready to upload: {selectedName}</p>
        ) : null}
        <div className="form-actions">
          <button
            className="btn"
            disabled={replacing}
            type="submit"
          >
            <UploadIcon />
            {replacing ? "Replacing..." : "Replace File"}
          </button>
        </div>
      </form>
    </section>
  );
}
