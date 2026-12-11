import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ForgotPasswordForm } from "@/components/forgot-password-form";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      asideTitle="Reset the password."
      asideText="We email a single-use link to the address on the account."
      title="Forgot password"
    >
      <ForgotPasswordForm />
      <p className="auth-links"><Link href="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}
