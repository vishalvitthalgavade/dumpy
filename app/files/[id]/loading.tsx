export default function FileReaderLoading() {
  return (
    <main className="shell" aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading file...</p>
      <div className="topbar" style={{ height: 68 }}>
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <span className="skeleton-line" style={{ display: "block", width: 120, height: 18 }} />
          </div>
        </div>
      </div>

      <article className="text-document">
        <div className="document-meta">
          <span className="skeleton-line" style={{ width: 96, height: 16 }} />
          <span className="skeleton-line" style={{ width: 84, height: 16 }} />
          <span className="skeleton-line" style={{ width: 76, height: 16 }} />
        </div>
        <span className="skeleton-line" style={{ display: "block", width: "52%", height: 28, marginBottom: 18 }} />
        <div className="preview-skeleton">
          <span className="skeleton-line" style={{ width: "92%", height: 14 }} />
          <span className="skeleton-line" style={{ width: "86%", height: 14 }} />
          <span className="skeleton-line" style={{ width: "90%", height: 14 }} />
          <span className="skeleton-line" style={{ width: "68%", height: 14 }} />
        </div>
      </article>
    </main>
  );
}
