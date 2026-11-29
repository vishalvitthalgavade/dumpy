"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { CheckIcon, CloseIcon, TrashIcon } from "@/components/Icons";

export function DeleteButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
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
          disabled={pending}
          type="submit"
        >
          {pending ? <span className="button-skeleton" /> : <CheckIcon />}
          <span>{pending ? "Deleting..." : "Confirm"}</span>
        </button>
        <button
          aria-label={`Cancel delete ${label}`}
          className="icon-btn compact-icon"
          disabled={pending}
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
      aria-label={pending ? `Deleting ${label}` : `Delete ${label}`}
      className="icon-btn danger"
      disabled={pending}
      onClick={() => setConfirming(true)}
      title={`Delete ${label}`}
      type="button"
    >
      {pending ? <span className="button-skeleton" /> : <TrashIcon />}
    </button>
  );
}
