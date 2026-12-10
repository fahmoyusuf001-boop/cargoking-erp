import Link from "next/link";
import { BrandPanel } from "@/components/brand-panel";
import { ForgotPasswordForm } from "@/components/forgot-password-form";

export default function ForgotPasswordPage() {
  return (
    <div className="auth-screen">
      <main className="login">
        <BrandPanel
          title="Reset the password."
          text="We email a single-use link to the address on the account."
          note="Port of Mombasa · KES and USD"
        />
        <section className="login-panel">
          <h2>Forgot password</h2>
          <ForgotPasswordForm />
          <p><Link href="/login">Back to sign in</Link></p>
        </section>
      </main>
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
