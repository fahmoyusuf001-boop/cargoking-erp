import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/components/login-form";
import { SESSION_EXPIRED_NOTICE } from "@/lib/session-token";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const query = await searchParams;
  return (
    <AuthShell
      asideTitle="The file starts with the BL."
      asideText="Updates, Delivery Order, Empty Return and Accounting. Each team sees its own work."
      title="Sign in"
      lede="Use your CargoKing email. A session lasts two hours."
    >
      <LoginForm notice={query.expired === "1" ? SESSION_EXPIRED_NOTICE : ""} />
      <p className="auth-links">
        <a href="/forgot-password">Forgot password?</a>
        <a href="/signup">Create an account</a>
        <a href="/client-signup">Client? Request portal access</a>
      </p>
    </AuthShell>
  );
}
