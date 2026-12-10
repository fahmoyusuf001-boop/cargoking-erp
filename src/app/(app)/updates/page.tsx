import Link from "next/link";
import { Tabs } from "@/components/tabs";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listUpdates } from "@/server/office-store";
import { formatDisplayDate } from "@/lib/dates";

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string; q?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) {
    return <section className="section"><h1>Updates is for the updates team.</h1></section>;
  }
  const query = await searchParams;
  const tab = query.tab === "registered" ? "registered" : query.tab === "discharged" ? "discharged" : query.tab === "awaiting" ? "awaiting" : "all";
  const [all, awaiting, discharged, registered] = await Promise.all([
    listUpdates("all"),
    listUpdates("awaiting"),
    listUpdates("discharged"),
    listUpdates("registered"),
  ]);
  const { rows, today } = tab === "awaiting" ? awaiting : tab === "discharged" ? discharged : tab === "registered" ? registered : all;
  const q = (query.q || "").trim().toLowerCase();
  const visible = q ? rows.filter((row) => `${row.blNumber} ${row.consigneeName}`.toLowerCase().includes(q)) : rows;
  const editable = can(user, "CLEARING", "edit");
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Updates · {today}</p>
          <h1>{tab === "awaiting" ? "Awaiting discharge" : tab === "discharged" ? "Discharged" : tab === "registered" ? "Entry Registered" : "All files"}</h1>
          <p>The BL number is the file. A gate-in date moves it to Delivery Order, not straight to Accounting.</p>
        </div>
        <div className="row">
          {editable ? <Link className="btn" href="/updates/new">New file</Link> : null}
          <a className="btn secondary" href={`/api/export/updates?tab=${tab}&format=xlsx`}>Excel</a>
          <a className="btn secondary" href={`/api/export/updates?tab=${tab}&format=pdf`}>PDF</a>
        </div>
      </div>
      <div className="row">
        <Tabs tabs={[
          { href: "/updates", label: "All files", count: all.rows.length, active: tab === "all" },
          { href: "/updates?tab=awaiting", label: "Awaiting discharge", count: awaiting.rows.length, active: tab === "awaiting" },
          { href: "/updates?tab=discharged", label: "Discharged", count: discharged.rows.length, active: tab === "discharged" },
          { href: "/updates?tab=registered", label: "Entry Registered", count: registered.rows.length, active: tab === "registered" },
        ]} />
        <form action="/updates" method="get">
          {tab !== "all" ? <input type="hidden" name="tab" value={tab} /> : null}
          <input name="q" placeholder="BL or consignee" defaultValue={query.q || ""} />
        </form>
      </div>
      <section className="section">
        <table>
          <thead>
            <tr>
              <th>Received</th><th>Consignee</th><th>Client</th><th>BL</th><th>Cargo</th><th>ETA</th><th>Gate In</th><th>Storage</th><th></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className={row.priority ? "priority" : undefined}>
                <td>{formatDisplayDate(row.dateReceived)}</td>
                <td>{row.consigneeName}</td>
                <td>{row.clientLabel || "—"}</td>
                <td><Link href={`/updates/${row.id}`}>{row.blNumber}</Link></td>
                <td>{row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}</td>
                <td>{formatDisplayDate(row.eta)}</td>
                <td>{formatDisplayDate(row.gateInDate)}</td>
                <td>{row.storage ? <span className={`pill ${row.storage.tone === "green" ? "green" : row.storage.tone === "amber" ? "amber" : "red"}`}>{row.storage.daysLeft < 0 ? `${Math.abs(row.storage.daysLeft)} overdue` : `${row.storage.daysLeft}d left`}</span> : "—"}</td>
                <td>{row.entryRegistered ? <span className="pill green">Entry</span> : row.priority ? <span className="pill red">Priority</span> : row.discharged ? <span className="pill amber">Discharged</span> : <span className="pill amber">Awaiting</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 ? <p className="muted">No files in this list.</p> : null}
      </section>
    </>
  );
}
