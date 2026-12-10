import { LoginForm } from "@/components/login-form";

const DEMOS = [
  ["Admin", "amina.owner@demo.cargoking.test"],
  ["Updates", "updates.team@demo.cargoking.test"],
  ["Delivery Order", "do.team@demo.cargoking.test"],
  ["Accounts", "wanjiku.accounts@demo.cargoking.test"],
  ["Empty Return", "empty.team@demo.cargoking.test"],
];

export default function LoginPage() {
  return (
    <main className="login">
      <section className="login-hero">
        <div>
          <img className="login-logo" src="/brand/logo.png" alt="CargoKing Express Limited. Power Beyond Cargo." />
          <h1 style={{ marginTop: 28 }}>The file starts with the BL.</h1>
          <p style={{ marginTop: 16, maxWidth: 440 }}>
            Updates, Delivery Order, Empty Return and Accounting. Each team sees its own work.
            This build is loaded with labelled DEMO data.
          </p>
        </div>
        <p className="muted">Port of Mombasa · KES and USD</p>
      </section>
      <section className="login-panel">
        <h2>Sign in</h2>
        <LoginForm />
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
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </main>
  );
}
