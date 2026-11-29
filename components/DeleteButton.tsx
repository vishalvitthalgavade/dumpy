"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CloseIcon, TrashIcon } from "@/components/Icons";

export function DeleteButton({
  label,
  onConfirm,
  busy = false
}: {
  label: string;
  onConfirm: () => void;
  busy?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) {
      return;
    }
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  if (confirming) {
    return (
      <span className="delete-confirm-group">
        <button
          aria-label={`Confirm delete ${label}`}
          className="btn compact danger confirm-delete-btn"
          disabled={busy}
          onClick={() => {
            setConfirming(false);
            onConfirm();
          }}
          type="button"
        >
          {busy ? <span className="button-skeleton" /> : <CheckIcon />}
          <span>{busy ? "Deleting…" : "Confirm"}</span>
        </button>
        <button
          aria-label={`Cancel delete ${label}`}
          className="icon-btn compact-icon"
          disabled={busy}
          onClick={() => setConfirming(false)}
          title="Cancel"
          type="button"
        >
          <CloseIcon />
        </button>
      </span>
    );
  }

  return (
    <button
      aria-label={busy ? `Deleting ${label}` : `Delete ${label}`}
      className="icon-btn danger"
      disabled={busy}
      onClick={() => setConfirming(true)}
      title={`Delete ${label}`}
      type="button"
    >
      {busy ? <span className="button-skeleton" /> : <TrashIcon />}
    </button>
  );
}
