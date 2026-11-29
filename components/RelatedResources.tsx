import Link from "next/link";
import { FileIcon, TextIcon } from "@/components/Icons";
import type { StoredFile, TextEntry } from "@/lib/db";
import { formatBytes, formatShortDate } from "@/lib/format";
import { isTextFile } from "@/lib/text-files";

export function RelatedResources({
  files,
  notes
}: {
  files: StoredFile[];
  notes: TextEntry[];
}) {
  if (files.length === 0 && notes.length === 0) {
    return null;
  }

  return (
    <section className="related-section">
      <div className="section-title">
        <div>
          <p className="kicker">Discover more</p>
          <h3>Related Resources</h3>
        </div>
      </div>
      <div className="related-grid">
        {files.map((file) => {
          const href = isTextFile(file.fileName, file.mimeType)
            ? `/files/${file.id}`
            : `/api/files/${file.id}`;
          return (
            <Link
              className="spotlight-card"
              href={href}
              key={`rel-file-${file.id}`}
              prefetch={false}
            >
              <div className="spotlight-card-top">
                <span className="resource-icon file-type-icon spotlight-icon">
                  <FileIcon />
                </span>
              </div>
              <h4>{file.title}</h4>
              <p className="muted">
                {file.fileName} &middot; {formatBytes(file.sizeBytes)}
              </p>
            </Link>
          );
        })}

        {notes.map((note) => (
          <Link
            className="spotlight-card"
            href={`/texts/${note.id}`}
            key={`rel-note-${note.id}`}
            prefetch={false}
          >
            <div className="spotlight-card-top">
              <span className="resource-icon text-icon spotlight-icon">
                <TextIcon />
              </span>
            </div>
            <h4>{note.title}</h4>
            <p className="muted">
              {note.characterCount.toLocaleString()} chars &middot;{" "}
              {formatShortDate(note.createdAt)}
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
}
