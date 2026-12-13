import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { isSuperAdmin } from "@/lib/account-guards";
import { formatNairobiStamp } from "@/lib/dates";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { smsAdminData } from "@/server/transport-store";

export default async function SmsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const query = await searchParams;
  const { recipients, outbox } = await smsAdminData();
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Admin</p><h1>SMS outbox</h1><p>Detention texts go out through Africa&apos;s Talking when the keys are set. Until then they stay in this list and the page does not fail.</p></div></div>
      <form className="form-grid" action="/api/admin/sms" method="post">
        <input type="hidden" name="action" value="add" />
        <label className="field">Name<input name="name" required /></label>
        <label className="field">Phone<input name="phone" required placeholder="+2547..." /></label>
        <button className="btn" type="submit">Add recipient</button>
      </form>
      <ul>
        {recipients.filter((person) => person.active).map((person) => (
          <li key={person.id}>{person.name} {person.phone}
            {isSuperAdmin(user) ? (
              <form action="/api/admin/sms" method="post">
                <input type="hidden" name="action" value="archive" />
                <input type="hidden" name="id" value={person.id} />
                <button className="btn secondary tiny" type="submit">Remove</button>
              </form>
            ) : (
              <ConfirmForm action="/api/admin/sms" subject={person.name}>
                <input type="hidden" name="action" value="archive" />
                <input type="hidden" name="id" value={person.id} />
                <button className="btn secondary tiny" type="submit">Request deletion</button>
              </ConfirmForm>
            )}
          </li>
        ))}
      </ul>
      <table>
        <thead><tr><th>When</th><th>To</th><th>Status</th><th>Message</th></tr></thead>
        <tbody>
          {outbox.map((row) => (
            <tr key={row.id}>
              <td>{formatNairobiStamp(row.createdAt)}</td>
              <td>{row.phone}</td>
              <td>{row.status}</td>
              <td>{row.body}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!outbox.length ? <p className="muted">No messages yet.</p> : null}
    </>
  );
}
