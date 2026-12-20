import { redirect } from "next/navigation";
import { isClientUser } from "@/lib/client-portal";
import { getCurrentUser } from "@/lib/session";

export default async function ClientPasswordPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isClientUser(user)) redirect("/");
  const query = await searchParams;
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Client portal</p>
          <h1>Change password</h1>
        </div>
      </div>
      <form className="section" action="/api/client/password" method="post">
        <label className="field">Current password<input name="current" type="password" required autoComplete="current-password" /></label>
        <label className="field">New password<input name="next" type="password" required minLength={8} autoComplete="new-password" /></label>
        <button className="btn" type="submit">Save password</button>
      </form>
    </>
  );
}
