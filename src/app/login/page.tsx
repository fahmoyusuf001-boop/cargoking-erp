const DEMOS = [
  ["Admin", "amina.owner@demo.cargoking.test"],
  ["Updates", "updates.team@demo.cargoking.test"],
  ["Delivery Order", "do.team@demo.cargoking.test"],
  ["Accounts", "wanjiku.accounts@demo.cargoking.test"],
  ["Empty Return", "empty.team@demo.cargoking.test"],
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const query = await searchParams;
  return (
    <main className="login">
      <section className="login-hero">
        <div>
          <div className="brand">
            <div className="mark">CK</div>
            <div>
              <strong>CARGOKING</strong>
              <span>Express Limited</span>
            </div>
          </div>
          <h1 style={{ marginTop: 28 }}>The file starts with the BL.</h1>
          <p style={{ marginTop: 16, maxWidth: 420, color: "#d5e2da" }}>
            Updates, Delivery Order, Empty Return and Accounting. Each team sees its own work.
            This build is loaded with labelled DEMO data.
          </p>
        </div>
        <p style={{ color: "#b7c7be" }}>Port of Mombasa · KES and USD</p>
      </section>
      <section className="login-panel">
        <h2>Sign in</h2>
        {query.error === "pending" ? <p className="flash bad">Waiting for an admin to approve your account.</p> : null}
        {query.error && query.error !== "pending" ? <p className="flash bad">Email or password is wrong.</p> : null}
        <form action="/api/auth/login" method="post" className="grid">
          <label className="field">
            Email
            <input name="email" type="email" autoComplete="username" required defaultValue="amina.owner@demo.cargoking.test" />
          </label>
          <label className="field">
            Password
            <input name="password" type="password" autoComplete="current-password" required defaultValue="Demo#2026" />
          </label>
          <button className="btn" type="submit">
            Enter the office
          </button>
        </form>
        <p><a href="/signup">Create an account</a></p>
        <div>
          <p className="label">Demo password for every account: Demo#2026</p>
          <table className="demo-accounts">
            <tbody>
              {DEMOS.map(([role, email]) => (
                <tr key={email}>
                  <th>{role}</th>
                  <td>{email}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
