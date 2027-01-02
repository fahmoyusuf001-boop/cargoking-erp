import Link from "next/link";
import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { formatDisplayDate } from "@/lib/dates";
import { containerTripStatus, notRecordedContainers, unrecordedMatches } from "@/lib/unrecorded-trips";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listUnrecordedTrips } from "@/server/transport-store";
import { fuelPaidMap } from "@/server/fuel-store";
import { fuelContainerKey, fuelPaidLabel } from "@/lib/fuel-records";

function listHref(q: string, open?: string) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (open) params.set("open", open);
  const text = params.toString();
  return text ? `/transport/unrecorded?${text}` : "/transport/unrecorded";
}

export default async function UnrecordedTripsPage({ searchParams }: { searchParams: Promise<{ q?: string; open?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const q = (query.q || "").trim();
  const openId = (query.open || "").trim();
  const rows = (await listUnrecordedTrips()).filter((row) => unrecordedMatches(row, q));
  const fuelPaid = await fuelPaidMap();
  const canRecord = can(user, "TRANSPORT", "edit");
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Transport</p>
          <h1>Unrecorded trips</h1>
          <p>D.O-paid BLs discharged after 15 Dec 2026 that still have a container with no trip. A recorded container leaves this list. A BL leaves when every container is recorded.</p>
        </div>
      </div>
      <TransportTabs active="unrecorded" />
      <p><span className="pill grey">Discharged after 15 Dec 2026</span></p>
      <form method="get" className="row">
        <label className="field">Search BL, client, consignee or container
          <input name="q" defaultValue={q} />
        </label>
        <button className="btn secondary" type="submit">Search</button>
      </form>
      <p className="muted">{rows.length} BL{rows.length === 1 ? "" : "s"} still waiting for a trip.</p>
      {rows.map((row) => {
        const opened = openId === row.id;
        const waiting = notRecordedContainers(row);
        return (
          <section className="section" key={row.id}>
            <p className="label">Consignee</p>
            <h2>{row.consignee}</h2>
            <p>
              <Link href={listHref(q, opened ? undefined : row.id)}><strong>BL {row.blNumber}</strong></Link>
              {" · "}{row.client || "—"}
            </p>
            <p>Discharge {formatDisplayDate(row.dischargeDate)} · {row.total} container{row.total === 1 ? "" : "s"} · {row.recorded} recorded · {row.balance} remaining</p>
            {row.note ? <p className="warn">{row.note}</p> : null}
            {waiting.length ? (
              <p>
                Not recorded: {waiting.map((container) => container.number || "Number not listed").join(", ")}
              </p>
            ) : null}
            {waiting.length ? (
              <table>
                <thead><tr><th>Container</th><th>Size</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  {waiting.map((container) => (
                    <tr key={container.id}>
                      <td>{container.number || "Number not listed"}<SpecialCargoTag label={container.specialTag} />{container.number && fuelPaid[fuelContainerKey(container.number)] ? <span className="pill green"> {fuelPaidLabel(fuelPaid[fuelContainerKey(container.number)])}</span> : null}</td>
                      <td>{container.size || "—"}</td>
                      <td><span className="pill amber">{containerTripStatus(false)}</span></td>
                      <td>{container.number && canRecord ? <Link className="btn secondary" href={`/transport/trip?bl=${encodeURIComponent(row.blNumber)}&container=${encodeURIComponent(container.number)}`}>Record trip</Link> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : canRecord ? <Link className="btn secondary" href="/transport/trip">Record trip</Link> : null}
            {opened ? (
              <div>
                <h3>Container records for BL {row.blNumber}</h3>
                <p className="muted">Consignee {row.consignee}. Click the BL number again to hide these records.</p>
                {row.containers.length ? (
                  <table>
                    <thead><tr><th>Container</th><th>Size</th><th>Status</th><th>Truck</th><th>Loading date</th><th></th></tr></thead>
                    <tbody>
                      {row.containers.map((container) => (
                        <tr key={container.id}>
                          <td>{container.number || "Number not listed"}<SpecialCargoTag label={container.specialTag} />{container.number && fuelPaid[fuelContainerKey(container.number)] ? <span className="pill green"> {fuelPaidLabel(fuelPaid[fuelContainerKey(container.number)])}</span> : null}</td>
                          <td>{container.size || "—"}</td>
                          <td><span className={`pill ${container.recorded ? "green" : "amber"}`}>{containerTripStatus(container.recorded)}</span></td>
                          <td>{container.truck || "—"}</td>
                          <td>{container.loadingDate ? formatDisplayDate(container.loadingDate) : "—"}</td>
                          <td>{!container.recorded && container.number && canRecord ? <Link className="btn secondary" href={`/transport/trip?bl=${encodeURIComponent(row.blNumber)}&container=${encodeURIComponent(container.number)}`}>Record trip</Link> : null}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <p className="muted">No container numbers are listed on this BL yet.</p>}
              </div>
            ) : (
              <p className="muted">Click the BL number to view every container record on this BL.</p>
            )}
          </section>
        );
      })}
      {!rows.length ? <p className="muted">No unrecorded trips match this search.</p> : null}
    </>
  );
}
