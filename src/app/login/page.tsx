import { BrandPanel } from "@/components/brand-panel";
import { LoginForm } from "@/components/login-form";
import { SESSION_EXPIRED_NOTICE } from "@/lib/session-token";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const query = await searchParams;
  return (
    <div className="auth-screen">
      <main className="login">
        <BrandPanel
          title="The file starts with the BL."
          text="Updates, Delivery Order, Empty Return and Accounting. Each team sees its own work."
          note="Port of Mombasa · KES and USD"
        />
        <section className="login-panel">
          <h2>Sign in</h2>
          <LoginForm notice={query.expired === "1" ? SESSION_EXPIRED_NOTICE : ""} />
          <p><a href="/forgot-password">Forgot password?</a></p>
          <p><a href="/signup">Create an account</a></p>
        </section>
      </main>
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
