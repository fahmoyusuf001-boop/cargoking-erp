import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";

export default async function ClientSignupPage({ searchParams }: { searchParams: Promise<{ error?: string; submitted?: string }> }) {
  const query = await searchParams;
  if (query.submitted === "1") {
    return (
      <AuthShell
        asideTitle="Follow your release."
        asideText="Cargoking Express Limited reviews each request before any shipment status is shown."
        title="Request submitted"
        lede="Thank you — your access request has been submitted. Cargoking Express Limited will review and approve your account in a short while, before you can sign in."
      >
        <p className="flash good" role="status">Request submitted</p>
        <p className="auth-links"><a className="btn" href="/login">Back to sign in</a></p>
      </AuthShell>
    );
  }
  return (
    <AuthShell
      asideTitle="Follow your release."
      asideText="Request portal access. Cargoking Express Limited approves the account before any shipment status is shown."
      title="Request client portal access"
      lede="Submit your details below. Cargoking Express Limited will review and approve your account."
    >
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <form action="/api/client-signup" method="post" className="auth-form">
        <label className="field">Full name<input name="name" required autoComplete="name" /></label>
        <label className="field">Email<input name="email" type="email" required autoComplete="username" /></label>
        <label className="field">Password<input name="password" type="password" required minLength={8} autoComplete="new-password" /></label>
        <label className="field">Phone number <span className="muted">optional</span><input name="phone" type="tel" autoComplete="tel" /></label>
        <label className="field">Client / Company name<input name="company" required placeholder="e.g. Kaish, Orient, Summer" /></label>
        <button className="btn auth-submit" type="submit">Request access</button>
      </form>
      <p className="auth-links"><Link href="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}
