import { LoginForm } from "@/components/login-form";

export default function LoginPage() {
  return (
    <div className="auth-screen">
      <main className="login">
        <section className="login-hero">
          <div>
            <img className="login-logo" src="/brand/logo.png" alt="CargoKing Express Limited. Power Beyond Cargo." />
            <h1 style={{ marginTop: 28 }}>The file starts with the BL.</h1>
            <p style={{ marginTop: 16, maxWidth: 440 }}>
              Updates, Delivery Order, Empty Return and Accounting. Each team sees its own work.
            </p>
          </div>
          <p className="muted">Port of Mombasa · KES and USD</p>
        </section>
        <section className="login-panel">
          <h2>Sign in</h2>
          <LoginForm />
          <p><a href="/signup">Create an account</a></p>
        </section>
      </main>
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
