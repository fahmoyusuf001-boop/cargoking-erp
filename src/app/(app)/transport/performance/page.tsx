import Link from "next/link";
import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { nairobiToday } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { delayReasonLabel } from "@/lib/truck-performance";
import { getCurrentUser } from "@/lib/session";
import { truckPerformance } from "@/server/truck-performance-store";

const TABS = [
  { key: "delayed", label: "Delayed Trucks" },
  { key: "week", label: "Trips per Week" },
  { key: "month", label: "Monthly Trips" },
  { key: "worst", label: "Worst Performing Trucks" },
] as const;

export default async function TruckPerformancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const tab = TABS.some((item) => item.key === query.tab) ? query.tab! : "delayed";
  const report = await truckPerformance({ tab, week: query.week, month: query.month });
  const canEdit = can(user, "TRANSPORT", "edit");
  const back = `/transport/performance?tab=${tab}&week=${report.week}&month=${report.month}`;
  const company = query.company === "NEXUS" ? "NEXUS" : query.company === "CARGOKING" ? "CARGOKING" : "";
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Truck Performance</h1><p>Cargoking and Nexus trucks only.</p></div></div>
      <TransportTabs active="performance" />
      <p className="row">
        {TABS.map((item) => (
          <Link key={item.key} className={tab === item.key ? "btn" : "btn secondary"} href={`/transport/performance?tab=${item.key}&week=${report.week}&month=${report.month}`}>{item.label}</Link>
        ))}
      </p>
      {tab === "delayed" ? (
        <>
          {report.delayed.length === 0 ? <p className="muted">No Cargoking or Nexus truck is delayed.</p> : null}
          {report.delayed.map((row) => (
            <section className="section" key={row.truckId}>
              <h2>{row.plate} · {row.companyLabel}</h2>
              <p>{row.kindLabel} · {row.days} days · {row.container} · {row.client}</p>
              {canEdit ? (
                <form className="form-grid" action="/api/transport/delay" method="post">
                  <input type="hidden" name="truckId" value={row.truckId} />
                  <input type="hidden" name="tripId" value={row.tripId} />
                  <input type="hidden" name="kind" value={row.kind} />
                  <input type="hidden" name="daysElapsed" value={String(row.days)} />
                  <input type="hidden" name="back" value={back} />
                  <label className="field">Reason
                    <select name="reasonType" required defaultValue="">
                      <option value="">Choose</option>
                      <option value="CLIENT_OFFLOAD">Client delayed offloading</option>
                      <option value="MECHANICAL">Mechanical / Breakdown</option>
                      <option value="PORT">Port / Congestion</option>
                      <option value="DRIVER_OTHER">Driver / Other</option>
                    </select>
                  </label>
                  <label className="field">How long, if mechanical<input name="mechanicalDuration" placeholder="e.g. 6 hours or 2 days" /></label>
                  <label className="field">Client charged
                    <select name="clientCharged" defaultValue="">
                      <option value="">If client delayed</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </label>
                  <label className="field">Charge amount<input name="clientChargeAmount" inputMode="decimal" /></label>
                  <label className="field">Notes<input name="notes" /></label>
                  <button className="btn" type="submit">Save delay reason</button>
                </form>
              ) : null}
              <details>
                <summary>Delay history ({row.history.length})</summary>
                {row.history.length === 0 ? <p className="muted">No delay reason recorded yet.</p> : (
                  <table>
                    <thead><tr><th>When</th><th>Type</th><th>Reason</th><th>Days</th><th>Detail</th><th>By</th></tr></thead>
                    <tbody>
                      {row.history.map((item) => (
                        <tr key={item.id}>
                          <td>{item.recordedAt.toISOString().slice(0, 10)}</td>
                          <td>{item.kind === "IDLE" ? "Idle >2 days" : "Open trip >2 days"}</td>
                          <td>{delayReasonLabel(item.reasonType)}</td>
                          <td>{item.daysElapsed}</td>
                          <td>
                            {item.reasonType === "MECHANICAL" ? item.mechanicalDuration : null}
                            {item.reasonType === "CLIENT_OFFLOAD" ? `Client charged: ${item.clientCharged ? "Yes" : "No"}${item.clientChargeAmount != null ? ` · ${item.clientChargeAmount}` : ""}` : null}
                            {item.notes ? ` ${item.notes}` : ""}
                          </td>
                          <td>{item.recordedBy.name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </details>
            </section>
          ))}
        </>
      ) : null}
      {tab === "week" ? (
        <>
          <form className="row" method="get">
            <input type="hidden" name="tab" value="week" />
            <label className="field">Week of<input type="date" name="week" defaultValue={report.week} /></label>
            <button className="btn" type="submit">Show</button>
          </form>
          <p className="muted">{report.fromWeek.split("-").reverse().join("/")}–{report.toWeek.split("-").reverse().join("/")}</p>
          {report.weekly.map((group) => (
            <section className="section" key={group.company}>
              <h2>{group.label}</h2>
              <table>
                <thead><tr><th>Truck</th><th>Trips this week</th></tr></thead>
                <tbody>
                  {group.trucks.map((truck) => <tr key={truck.id}><td>{truck.plate}</td><td>{truck.trips}</td></tr>)}
                </tbody>
              </table>
              {group.trucks.length === 0 ? <p className="muted">No {group.label} trucks.</p> : null}
            </section>
          ))}
        </>
      ) : null}
      {tab === "month" ? (
        <>
          <form className="row" method="get">
            <input type="hidden" name="tab" value="month" />
            {company ? <input type="hidden" name="company" value={company} /> : null}
            <label className="field">Month<input type="month" name="month" defaultValue={report.month} /></label>
            <button className="btn" type="submit">Show</button>
          </form>
          {!company ? report.monthly.map((group) => (
            <p key={group.company}><Link href={`/transport/performance?tab=month&month=${report.month}&company=${group.company}`}>{group.label}</Link> · {group.trips} trips</p>
          )) : report.monthly.filter((group) => group.company === company).map((group) => (
            <section className="section" key={group.company}>
              <p><Link href={`/transport/performance?tab=month&month=${report.month}`}>All companies</Link></p>
              <h2>{group.label} · {group.trips} trips</h2>
              <table>
                <thead><tr><th>Truck</th><th>Trips</th><th>Containers</th></tr></thead>
                <tbody>
                  {group.trucks.map((truck) => <tr key={truck.id}><td>{truck.plate}</td><td>{truck.trips}</td><td>{truck.containers.join(", ") || "—"}</td></tr>)}
                </tbody>
              </table>
            </section>
          ))}
        </>
      ) : null}
      {tab === "worst" ? (
        <>
          <form className="row" method="get">
            <input type="hidden" name="tab" value="worst" />
            <label className="field">Month<input type="month" name="month" defaultValue={report.month} /></label>
            <button className="btn" type="submit">Show</button>
          </form>
          <p className="muted">Trucks with fewer than 8 trips in {report.month}, fewest first.</p>
          {report.worst.map((group) => (
            <section className="section" key={group.company}>
              <h2>{group.label}</h2>
              <table>
                <thead><tr><th>Truck</th><th>Trips</th></tr></thead>
                <tbody>
                  {group.trucks.map((truck) => <tr key={truck.id}><td>{truck.plate}</td><td>{truck.trips}</td></tr>)}
                </tbody>
              </table>
              {group.trucks.length === 0 ? <p className="muted">No {group.label} truck is under 8 trips.</p> : null}
            </section>
          ))}
        </>
      ) : null}
    </>
  );
}
