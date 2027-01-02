import { redirect } from "next/navigation";
import { formatNairobiStamp } from "@/lib/dates";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { alertEmailLog, detentionAlertEmail, previewDetentionMail } from "@/server/detention-mail";

export default async function AlertEmailsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const query = await searchParams;
  const [email, preview, log] = await Promise.all([detentionAlertEmail(), previewDetentionMail(), alertEmailLog()]);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Admin</p>
          <h1>Alert emails</h1>
          <p>One detention digest at 08:00 and 15:00 Nairobi time, only when a container is overdue and not confirmed returned. Nothing is sent when the list is empty.</p>
        </div>
      </div>
      <form className="row" action="/api/admin/alerts" method="post">
        <input type="hidden" name="action" value="email" />
        <label className="field">Send detention alerts to<input name="email" type="email" required defaultValue={email} /></label>
        <button className="btn" type="submit">Save</button>
      </form>
      <section className="section">
        <h2>Dry run</h2>
        {preview.send ? (
          <>
            <p>{preview.subject}</p>
            <p>To {preview.to}. {preview.guarantees.length} guarantee reminders would be included.</p>
            <table>
              <thead><tr><th>Client</th><th>BL</th><th>Container</th><th>Size</th><th>Depot</th><th>Days</th><th>USD/day</th><th>Total</th><th>Truck / driver</th></tr></thead>
              <tbody>
                {preview.detention.map((row) => (
                  <tr key={row.blId + row.number}>
                    <td>{row.client}</td>
                    <td><a href={row.href}>{row.blNumber}</a></td>
                    <td>{row.number}</td>
                    <td>{row.size}</td>
                    <td>{row.depot}</td>
                    <td>{row.days}</td>
                    <td>{row.rate}</td>
                    <td>{row.total}</td>
                    <td>{row.truck} / {row.driver}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : <p>Nothing would be sent. No container is in detention.</p>}
      </section>
      <section className="section">
        <h2>Send log</h2>
        <table>
          <thead><tr><th>When</th><th>To</th><th>Subject</th><th>Containers</th><th>USD</th><th>Result</th></tr></thead>
          <tbody>
            {log.map((row) => (
              <tr key={row.id}>
                <td>{formatNairobiStamp(row.at)}</td>
                <td>{row.recipient}</td>
                <td>{row.subject}</td>
                <td>{row.containerCount}</td>
                <td>{row.totalUsd}</td>
                <td>{row.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!log.length ? <p className="muted">No detention emails yet.</p> : null}
      </section>
    </>
  );
}
