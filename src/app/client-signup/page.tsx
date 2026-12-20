import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";

export default async function ClientSignupPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const query = await searchParams;
  return (
    <AuthShell
      asideTitle="Follow your release."
      asideText="Request portal access. Cargoking Express Limited approves the account before any shipment status is shown."
      title="Request client portal access"
      lede="Tell us who you are. We do not show the client list on this page."
    >
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      <form action="/api/client-signup" method="post" className="auth-form">
        <label className="field">Full name<input name="name" required autoComplete="name" /></label>
        <label className="field">Email<input name="email" type="email" required autoComplete="username" /></label>
        <label className="field">Password<input name="password" type="password" required minLength={8} autoComplete="new-password" /></label>
        <label className="field">Phone number <span className="muted">optional</span><input name="phone" type="tel" autoComplete="tel" /></label>
        <label className="field">Company / client name<input name="company" required /></label>
        <label className="field">Consignees or shipments to follow<textarea name="follow" rows={3} placeholder="Consignee names, BL numbers, or anything that identifies your shipments" /></label>
        <button className="btn auth-submit" type="submit">Request access</button>
      </form>
      <p className="auth-links"><Link href="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}
