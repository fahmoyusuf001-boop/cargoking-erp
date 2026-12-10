import Link from "next/link";
import { SignupForm } from "@/components/signup-form";

export default function SignupPage() {
  return (
    <div className="auth-screen">
      <main className="content auth-card">
        <img className="login-logo" src="/brand/logo.png" alt="CargoKing Express" />
        <h1>Create an account</h1>
        <p className="muted">Choose your team. The account stays inactive until an admin approves it.</p>
        <SignupForm />
        <p><Link href="/login">Back to sign in</Link></p>
      </main>
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
