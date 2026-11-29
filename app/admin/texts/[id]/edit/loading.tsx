export default function EditLoading() {
  return (
    <main className="shell" aria-busy="true" aria-live="polite">
      <div className="topbar" style={{ height: 68 }} />
      <section className="panel edit-panel" style={{ minHeight: 340 }}>
        <span className="skeleton-line" style={{ display: "block", width: 180, height: 22, marginBottom: 18 }} />
        <span className="skeleton-line" style={{ display: "block", width: "100%", height: 46, marginBottom: 16 }} />
        <span className="skeleton-line" style={{ display: "block", width: "100%", height: 210 }} />
      </section>
    </main>
  );
}
