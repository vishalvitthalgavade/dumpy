"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "@/components/Icons";
import { copyToClipboard } from "@/lib/clipboard";

export function CopyTextButton({
  className = "icon-btn",
  content,
  label = "Copy text",
  copiedLabel = "Copied",
  showLabel = false
}: {
  className?: string;
  content: string;
  label?: string;
  copiedLabel?: string;
  showLabel?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const ok = await copyToClipboard(content);
    if (!ok) {
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <button
      aria-label={copied ? copiedLabel : label}
      className={copied ? `${className} copied` : className}
      onClick={handleCopy}
      title={copied ? copiedLabel : label}
      type="button"
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span className={showLabel ? undefined : "sr-only"}>
        {copied ? copiedLabel : label}
      </span>
    </button>
  );
}
