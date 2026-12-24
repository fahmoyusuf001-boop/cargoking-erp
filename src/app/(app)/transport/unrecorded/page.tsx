import Link from "next/link";
import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { formatDisplayDate } from "@/lib/dates";
import { unrecordedMatches } from "@/lib/unrecorded-trips";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listUnrecordedTrips } from "@/server/transport-store";

export default async function UnrecordedTripsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const q = (query.q || "").trim();
  const rows = (await listUnrecordedTrips()).filter((row) => unrecordedMatches(row, q));
  const canRecord = can(user, "TRANSPORT", "edit");
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Transport</p>
          <h1>Unrecorded trips</h1>
          <p>BLs whose D.O payment is done, and at least one container still has no trip. A BL leaves this list when every container has a recorded trip.</p>
        </div>
      </div>
      <TransportTabs active="unrecorded" />
      <form method="get" className="row">
        <label className="field">Search BL, client, consignee or container
          <input name="q" defaultValue={q} />
        </label>
        <button className="btn secondary" type="submit">Search</button>
      </form>
      <p className="muted">{rows.length} BL{rows.length === 1 ? "" : "s"} still waiting for a trip.</p>
      {rows.map((row) => (
        <section className="section" key={row.id}>
          <h2>{row.blNumber}</h2>
          <p>{row.consignee} · {row.client || "—"}</p>
          <p>{row.total} container{row.total === 1 ? "" : "s"} · {row.recorded} recorded · {row.balance} remaining</p>
          {row.note ? <p className="warn">{row.note}</p> : null}
          {row.containers.length ? (
            <table>
              <thead><tr><th>Container</th><th>Size</th><th>Status</th><th>Truck</th><th>Loading date</th><th></th></tr></thead>
              <tbody>
                {row.containers.map((container) => (
                  <tr key={container.id}>
                    <td>{container.number || "Number not listed"}</td>
                    <td>{container.size || "—"}</td>
                    <td>{container.recorded ? <span className="pill green">Recorded</span> : <span className="pill amber">Pending</span>}</td>
                    <td>{container.truck || "—"}</td>
                    <td>{container.loadingDate ? formatDisplayDate(container.loadingDate) : "—"}</td>
                    <td>{!container.recorded && container.number && canRecord ? <Link className="btn secondary" href={`/transport/trip?bl=${encodeURIComponent(row.blNumber)}&container=${encodeURIComponent(container.number)}`}>Record trip</Link> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : canRecord ? <Link className="btn secondary" href="/transport/trip">Record trip</Link> : null}
        </section>
      ))}
      {!rows.length ? <p className="muted">No unrecorded trips match this search.</p> : null}
    </>
  );
}
