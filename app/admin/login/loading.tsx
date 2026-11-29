export default function LoginLoading() {
  return (
    <main className="login" aria-busy="true" aria-live="polite">
      <section className="panel auth-card" style={{ minHeight: 280 }}>
        <span className="skeleton-line" style={{ display: "block", width: 150, height: 24, marginBottom: 20 }} />
        <span className="skeleton-line" style={{ display: "block", width: "100%", height: 46, marginBottom: 14 }} />
        <span className="skeleton-line" style={{ display: "block", width: "100%", height: 44 }} />
      </section>
    </main>
  );
}
