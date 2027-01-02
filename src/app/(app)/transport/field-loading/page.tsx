import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { TruckRecord } from "@/components/truck-record";
import { Tabs } from "@/components/tabs";
import { TransportTabs } from "@/components/transport-tabs";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { formatDisplayDate, formatNairobiDateTime } from "@/lib/dates";
import { canRecordTransportFieldCheck, canSeeTransportFieldCheck, canUndoFieldLoading } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listFieldChecks, trucksToRegister } from "@/server/field-check";

export const dynamic = "force-dynamic";

export default async function TransportFieldCheckPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; client?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canSeeTransportFieldCheck(user)) redirect("/");
  const query = await searchParams;
  const recorded = query.tab === "recorded";
  const q = (query.q || "").trim().toLowerCase();
  const client = (query.client || "").trim();
  const [lines, trucks] = await Promise.all([listFieldChecks(), trucksToRegister()]);
  const pool = lines.filter((line) => (recorded ? Boolean(line.recordedAt) : !line.recordedAt));
  const clients = [...new Set(pool.map((line) => line.client))].filter(Boolean).sort();
  const shown = pool.filter((line) => {
    if (client && line.client !== client) return false;
    if (!q) return true;
    return [line.blNumber, line.client, line.consignee, line.container, line.plate, line.ownerName, line.transportCompany, line.loadedByName].join(" ").toLowerCase().includes(q);
  });
  const canRecord = canRecordTransportFieldCheck(user);
  const canUndo = canUndoFieldLoading(user);
  const href = (next: "pending" | "recorded") => {
    const params = new URLSearchParams();
    if (next === "recorded") params.set("tab", "recorded");
    if (q) params.set("q", q);
    if (client) params.set("client", client);
    const text = params.toString();
    return text ? `/transport/field-loading?${text}` : "/transport/field-loading";
  };
  return (
    <>
      <SpecialCargoBanner />
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Transport</p>
          <h1>Field Loading Check</h1>
          <p>Loads confirmed by the field team. Confirming here records that Transport has captured the trip. It does not change the Field Loading list.</p>
        </div>
      </div>
      <TransportTabs active="field" />
      {trucks.length ? (
        <section className="section">
          <h2>Trucks to register</h2>
          <ul>
            {trucks.map((truck) => (
              <li key={`${truck.plate}-${truck.blNumber}`}>
                <TruckRecord plate={truck.plate} ownerName={truck.ownerName} source="OTHER" />{truck.ownerPhone ? ` · ${truck.ownerPhone}` : ""} · BL {truck.blNumber}
                {" "}
                <Link href={`/transport?${new URLSearchParams({ plate: truck.plate, ownerName: truck.ownerName, phone: truck.ownerPhone, company: truck.company }).toString()}`}>Register this truck</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Tabs plain tabs={[
        { href: href("pending"), label: "Pending Recording", count: lines.filter((line) => !line.recordedAt).length, active: !recorded },
        { href: href("recorded"), label: "Already Captured", count: lines.filter((line) => line.recordedAt).length, active: recorded },
      ]} />
      <form className="search-line" action="/transport/field-loading" method="get">
        {recorded ? <input type="hidden" name="tab" value="recorded" /> : null}
        <label className="field" style={{ flex: 1 }}>Search<input name="q" defaultValue={query.q || ""} placeholder="BL, consignee, container, truck" /></label>
        <label className="field">Client
          <select name="client" defaultValue={client}>
            <option value="">All clients</option>
            {clients.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <button className="btn" type="submit">Search</button>
      </form>
      {!canRecord ? <p className="muted">You can look. Confirming a recording needs Transport edit access, or Admin or Super Admin.</p> : null}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>BL</th><th>Client</th><th>Consignee</th><th>Container</th><th>Loading date</th><th>Loaded by</th><th>Truck</th><th>Transport company</th><th>Field notes</th><th>Confirmed by field</th>
              {recorded ? <th>Recorded by</th> : null}
              <th></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((line) => (
              <tr key={line.key}>
                <td>{line.blNumber}</td>
                <td>{line.client}</td>
                <td>{line.consignee}</td>
                <td>{line.container}<SpecialCargoTag label={line.specialTag} /></td>
                <td>{formatDisplayDate(line.loadedOn)}</td>
                <td>{line.loadedByName}</td>
                <td><TruckRecord plate={line.plate === "—" ? "" : line.plate} ownerName={line.ownerName} source={line.source} truckId={line.truckId} />{line.warning ? <div><span className="pill amber">Mismatch</span></div> : null}</td>
                <td>{line.transportCompany}</td>
                <td>{line.notes || "—"}</td>
                <td>{line.fieldConfirmedBy} · {formatNairobiDateTime(line.fieldConfirmedAt)}</td>
                {recorded ? <td>{line.recordedBy} · {line.recordedAt ? formatNairobiDateTime(line.recordedAt) : "—"}</td> : null}
                <td>
                  {line.warning ? <p className="warn">{line.warning} Saving is not blocked.</p> : null}
                  {!recorded && canRecord ? (
                    <form action="/api/transport/field-check" method="post">
                      <input type="hidden" name="action" value="record" />
                      <input type="hidden" name="fieldLoadingId" value={line.fieldLoadingId} />
                      <input type="hidden" name="container" value={line.container} />
                      <button className="btn tiny" type="submit">Confirm recorded</button>
                    </form>
                  ) : null}
                  {recorded && canUndo ? (
                    <ConfirmForm action="/api/transport/field-check" subject={`${line.blNumber} ${line.container}`}>
                      <input type="hidden" name="action" value="undo" />
                      <input type="hidden" name="fieldLoadingId" value={line.fieldLoadingId} />
                      <input type="hidden" name="container" value={line.container} />
                      <button className="btn secondary tiny" type="submit" value="Undo recording">Undo</button>
                    </ConfirmForm>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length ? <p className="muted">{recorded ? "Nothing has been captured yet." : "No field loads are waiting to be recorded."}</p> : null}
    </>
  );
}
