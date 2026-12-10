import Link from "next/link";
import { BrandPanel } from "@/components/brand-panel";
import { SignupForm } from "@/components/signup-form";

export default function SignupPage() {
  return (
    <div className="auth-screen">
      <main className="login">
        <BrandPanel
          title="Request access."
          text="Choose your team. An admin approves the account before you can sign in."
          note="Port of Mombasa · KES and USD"
        />
        <section className="login-panel">
          <h2>Create an account</h2>
          <SignupForm />
          <p><Link href="/login">Back to sign in</Link></p>
        </section>
      </main>
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
