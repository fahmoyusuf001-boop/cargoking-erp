export function AuthShell({
  asideTitle,
  asideText,
  title,
  lede,
  children,
}: {
  asideTitle: string;
  asideText: string;
  title: string;
  lede?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="auth-screen">
      <div className="auth-backdrop" aria-hidden="true">
        <div className="auth-grid" />
        <div className="auth-shape" />
      </div>
      <main className="auth-stage">
        <aside className="auth-aside">
          <p className="auth-kicker">Port of Mombasa · KES and USD</p>
          <h1>{asideTitle}</h1>
          <p>{asideText}</p>
        </aside>
        <section className="auth-card">
          <a className="auth-logo" href="/login">
            <img src="/brand/logo.png" alt="CargoKing Express Limited. Power Beyond Cargo." />
          </a>
          <h2>{title}</h2>
          {lede ? <p className="auth-lede">{lede}</p> : null}
          {children}
        </section>
      </main>
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
