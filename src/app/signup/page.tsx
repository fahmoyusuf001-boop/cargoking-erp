import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { SignupForm } from "@/components/signup-form";

export default function SignupPage() {
  return (
    <AuthShell
      asideTitle="Request access."
      asideText="Choose your team. An admin approves the account before you can sign in."
      title="Create an account"
      lede="Company email addresses only. Approval comes from an admin."
    >
      <SignupForm />
      <p className="auth-links"><Link href="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}
