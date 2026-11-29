"use client";

import { Fragment } from "react";

export function HighlightText({
  text,
  query
}: {
  text: string;
  query: string;
}) {
  const clean = query.trim();
  if (!clean) {
    return <>{text}</>;
  }

  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);

  if (parts.length <= 1) {
    return <>{text}</>;
  }

  const lowerClean = clean.toLowerCase();
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === lowerClean ? (
          <mark className="search-hit" key={index}>
            {part}
          </mark>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        )
      )}
    </>
  );
}
