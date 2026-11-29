"use client";

import { useEffect } from "react";
import { CloseIcon } from "@/components/Icons";

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
  onConfirm,
  onCancel
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        onCancel();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      aria-labelledby="confirm-modal-title"
      aria-modal="true"
      className="modal-backdrop"
      onClick={() => {
        if (!busy) onCancel();
      }}
      role="dialog"
    >
      <div
        className="modal-card confirm-modal-card"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3 id="confirm-modal-title">{title}</h3>
          <button
            aria-label="Close dialog"
            className="icon-btn compact-icon ghost"
            disabled={busy}
            onClick={onCancel}
            type="button"
          >
            <CloseIcon />
          </button>
        </div>
        <p className="modal-description">{description}</p>
        <div className="modal-actions">
          <button
            className="btn compact"
            disabled={busy}
            onClick={onCancel}
            type="button"
          >
            {cancelLabel}
          </button>
          <button
            className={`btn compact ${danger ? "danger" : "primary"}`}
            disabled={busy}
            onClick={onConfirm}
            type="button"
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
