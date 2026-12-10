import Link from "next/link";
import { BrandPanel } from "@/components/brand-panel";
import { ResetPasswordForm } from "@/components/reset-password-form";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const query = await searchParams;
  return (
    <div className="auth-screen">
      <main className="login">
        <BrandPanel
          title="Choose a new password."
          text="The link works once and expires after 30 minutes."
          note="Port of Mombasa · KES and USD"
        />
        <section className="login-panel">
          <h2>New password</h2>
          <ResetPasswordForm token={query.token || ""} />
          <p><Link href="/login">Back to sign in</Link></p>
        </section>
      </main>
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
