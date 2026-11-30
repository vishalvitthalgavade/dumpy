export default function AdminLoading() {
  return (
    <main className="shell admin-shell">
      <header className="topbar admin-topbar saas-topbar">
        <div className="brand">
          <div className="mark">D</div>
          <div>
            <h1>Admin</h1>
            <p>Loading dashboard...</p>
          </div>
        </div>
      </header>

      <section className="panel" aria-busy="true">
        <div className="skeleton-line skeleton-title" />
        <div className="skeleton-block" style={{ marginTop: 14, minHeight: 220 }} />
      </section>
    </main>
  );
}
