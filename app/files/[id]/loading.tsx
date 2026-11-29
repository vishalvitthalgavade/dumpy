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
        <span className="skeleton-line" style={{ display: "block", width: 220, height: 18, marginBottom: 18 }} />
        <span className="skeleton-line" style={{ display: "block", width: "65%", height: 38, marginBottom: 22 }} />
        <div className="reader-toolbar" style={{ minHeight: 58, marginBottom: 16 }} />
        <div className="reader-body" style={{ minHeight: 280 }}>
          <span className="skeleton-line" style={{ display: "block", width: "92%", height: 14, marginBottom: 12 }} />
          <span className="skeleton-line" style={{ display: "block", width: "84%", height: 14, marginBottom: 12 }} />
          <span className="skeleton-line" style={{ display: "block", width: "76%", height: 14, marginBottom: 12 }} />
          <span className="skeleton-line" style={{ display: "block", width: "60%", height: 14 }} />
        </div>
      </article>
    </main>
  );
}
