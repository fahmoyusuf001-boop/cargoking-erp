import Link from "next/link";
import { SIGNUP_ROLES } from "@/lib/office";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const query = await searchParams;
  return (
    <main className="content" style={{ maxWidth: 560, margin: "40px auto" }}>
      <img className="login-logo" src="/brand/logo.png" alt="CargoKing Express" />
      <h1>Create an account</h1>
      <p className="muted">Choose your team. The account stays inactive until an admin approves it.</p>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <form action="/api/auth/signup" method="post" className="grid">
        <label className="field">Name<input name="name" required /></label>
        <label className="field">Email<input name="email" type="email" required /></label>
        <label className="field">Password<input name="password" type="password" minLength={8} required /></label>
        <label className="field">Role
          <select name="role" required defaultValue="UPDATES">
            {SIGNUP_ROLES.map((role) => <option key={role.key} value={role.key}>{role.label}</option>)}
          </select>
        </label>
        <label className="field">Specify if Other<input name="specify" /></label>
        <button className="btn" type="submit">Request access</button>
      </form>
      <p><Link href="/login">Back to sign in</Link></p>
    </main>
  );
}
