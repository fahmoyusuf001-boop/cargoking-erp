import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ResetPasswordForm } from "@/components/reset-password-form";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const query = await searchParams;
  return (
    <AuthShell
      asideTitle="Choose a new password."
      asideText="The link works once and expires after 30 minutes."
      title="New password"
    >
      <ResetPasswordForm token={query.token || ""} />
      <p className="auth-links"><Link href="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}
