import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { ContainerSummaryText } from "@/components/container-summary";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { DocLink } from "@/components/file-link";
import { FieldInlineForm } from "@/components/field-inline-form";
import { FieldLoadingEdit } from "@/components/field-loading-edit";
import { FieldLoadingPlan } from "@/components/field-loading-plan";
import { FieldSearchNoticeList } from "@/components/field-search-notice";
import { DriverPhone } from "@/components/driver-phone";
import { GateOutBoard } from "@/components/gate-out-board";
import { GatePassActions } from "@/components/gate-pass-actions";
import { EstDate } from "@/components/est-date";
import { TruckRecord } from "@/components/truck-record";
import { Tabs } from "@/components/tabs";
import { formatDisplayDate, formatNairobiDateTime, nairobiDateTimeLocal, nairobiToday } from "@/lib/dates";
import { daysSinceDo, fieldLoadingTab, fieldRowMatches, fieldYardMatches, fieldYardTabs, loadingLate } from "@/lib/field-loading";
import { fieldCodeMatches, fieldSearchNotices } from "@/lib/field-loading-search";
import { compactCode } from "@/lib/module-search";
import { canConfirmFieldLoading, canDecideGateTruckChange, canEditFieldLoading, canSeeFieldLoading, canUndoFieldLoading } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { fieldStaff, fieldTruckChoices, listFieldLoading, lookupFieldLoadingFiles, type FieldGatePassView, type FieldQueueRow } from "@/server/field-loading";
import { readOwnFleetSettings } from "@/server/own-fleet-loads";

export const dynamic = "force-dynamic";

function passMatches(pass: FieldGatePassView, q: string, client: string): boolean {
  if (client && !pass.lines.some((line) => line.client === client)) return false;
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const hay = [pass.reference, pass.location, pass.notes, pass.preparedByName, ...pass.lines.flatMap((line) => [line.blNumber, line.entryNumber, line.client, line.consignee, line.container, line.destination, line.truck, line.notes])].join(" ").toLowerCase();
  if (query.split(/\s+/).filter(Boolean).every((part) => hay.includes(part))) return true;
  const compact = compactCode(q);
  if (compact.length < 3) return false;
  return pass.lines.some((line) => fieldCodeMatches(line.blNumber, q) || fieldCodeMatches(line.container, q) || fieldCodeMatches(line.entryNumber, q));
}

export default async function FieldLoadingPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; client?: string; missing?: string; yard?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canSeeFieldLoading(user)) redirect("/");
  const query = await searchParams;
  const tab = fieldLoadingTab(query.tab);
  const q = (query.q || "").trim();
  const client = (query.client || "").trim();
  const missing = query.missing === "do" || query.missing === "entry" ? query.missing : "";
  const yard = (query.yard || "").trim();
  const [{ awaiting, pending, gateOut, gateDone, delivered }, staff, trucks, searchHits, ownFleet] = await Promise.all([
    listFieldLoading(),
    canConfirmFieldLoading(user) || canEditFieldLoading(user) ? fieldStaff() : Promise.resolve([]),
    canConfirmFieldLoading(user) || canEditFieldLoading(user) ? fieldTruckChoices() : Promise.resolve([]),
    q ? lookupFieldLoadingFiles(q) : Promise.resolve([]),
    readOwnFleetSettings(),
  ]);
  const queue = tab === "delivered" ? delivered : tab === "pending" ? pending : awaiting;
  const passSource = tab === "gateout" ? gateOut : [];
  const clients = [...new Set((tab === "gateout" ? passSource.flatMap((pass) => pass.lines.map((line) => line.client)) : queue.map((row) => row.client)))].filter((name) => name && name !== "—").sort();
  const matchedRows = queue.filter((row) => fieldRowMatches(row, q, client) && (tab !== "awaiting" || !missing || row.missing === missing));
  const matchedPasses = passSource.filter((pass) => passMatches(pass, q, client));
  const yards = fieldYardTabs(tab === "gateout" ? matchedPasses.map((pass) => ({ locationKey: pass.locationKey, location: pass.location === "FOCUS CFS" ? "FOC" : pass.location })) : matchedRows);
  const activeYard = yards.some((item) => item.key === yard) ? yard : "";
  const shown = matchedRows.filter((row) => fieldYardMatches(row, activeYard));
  const shownPasses = matchedPasses.filter((pass) => fieldYardMatches(pass, activeYard));
  const notices = q ? fieldSearchNotices(q, searchHits, {
    tab,
    q,
    client,
    yard: activeYard,
    missing,
    shownBlNumbers: tab === "gateout" ? shownPasses.flatMap((pass) => pass.lines.map((line) => line.blNumber)) : shown.map((row) => row.blNumber),
    shownContainers: tab === "gateout" ? shownPasses.flatMap((pass) => pass.lines.map((line) => line.container)) : shown.flatMap((row) => row.containers),
  }) : [];
  const today = nairobiToday();
  const canConfirm = canConfirmFieldLoading(user);
  const canUndo = canUndoFieldLoading(user);
  const canDecideTruck = canDecideGateTruckChange(user);
  const canEdit = canEditFieldLoading(user);
  const queryOf = (next: { tab?: typeof tab; yard?: string }) => {
    const params = new URLSearchParams();
    const nextTab = next.tab ?? tab;
    const nextYard = next.yard === undefined ? activeYard : next.yard;
    if (nextTab !== "pending") params.set("tab", nextTab);
    if (q) params.set("q", q);
    if (client) params.set("client", client);
    if (nextTab === "awaiting" && missing) params.set("missing", missing);
    if (nextYard && nextYard !== "all") params.set("yard", nextYard);
    const text = params.toString();
    return text ? `/field-loading?${text}` : "/field-loading";
  };
  const back = queryOf({});
  const tabHref = (next: "awaiting" | "pending" | "gateout" | "delivered") => queryOf({ tab: next });
  const chasedAtDefault = nairobiDateTimeLocal();
  const printParams = new URLSearchParams({ tab });
  if (q) printParams.set("q", q);
  if (client) printParams.set("client", client);
  if (tab === "awaiting" && missing) printParams.set("missing", missing);
  if (activeYard) printParams.set("yard", activeYard);
  const printHref = `/api/field-loading/pdf?${printParams.toString()}`;
  return (
    <>
      <SpecialCargoBanner />
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Operations</p>
          <h1>Field Loading</h1>
          <p>Awaiting D.O. or Entry lists a file that has a registered entry or an issued D.O., but not both. Pending Loading is files that have both and are not yet on a loading plan. Saving a plan moves those containers to Awaiting Gate Out. Confirming Gate Out moves them to Delivered.</p>
        </div>
      </div>
      <Tabs plain tabs={[
        { href: tabHref("awaiting"), label: "Awaiting D.O. or Entry", count: awaiting.length, active: tab === "awaiting" },
        { href: tabHref("pending"), label: "Pending Loading", count: pending.length, active: tab === "pending" },
        { href: tabHref("gateout"), label: "Awaiting Gate Out", count: gateOut.length, active: tab === "gateout" },
        { href: tabHref("delivered"), label: "Delivered", count: delivered.length, active: tab === "delivered" },
      ]} />
      <Tabs className="yards" tabs={yards.map((item) => ({ href: queryOf({ yard: item.key === "all" ? "" : item.key }), label: item.label, count: item.count, active: item.key === "all" ? !activeYard : item.key === activeYard }))} />
      <form className="search-line field-search" action="/field-loading" method="get">
        {tab !== "pending" ? <input type="hidden" name="tab" value={tab} /> : null}
        {activeYard ? <input type="hidden" name="yard" value={activeYard} /> : null}
        <label className="field" style={{ flex: 1 }}>Search
          <input name="q" defaultValue={q} placeholder="BL, consignee, container, entry number, destination" />
        </label>
        <label className="field">Client
          <select name="client" defaultValue={client}>
            <option value="">All clients</option>
            {clients.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        {tab === "awaiting" ? (
          <label className="field">Missing
            <select name="missing" defaultValue={missing}>
              <option value="">All</option>
              <option value="do">D.O.</option>
              <option value="entry">Entry</option>
            </select>
          </label>
        ) : null}
        <button className="btn" type="submit">Search</button>
        <DocLink className="btn secondary" href={printHref}>Print PDF</DocLink>
      </form>
      <FieldSearchNoticeList notices={notices} />
      {!canConfirm ? <p className="muted">You can look. Logging a follow-up, preparing a loading plan, and confirming Gate Out need Delivery Order access, or Admin or Super Admin.</p> : null}
      {tab === "pending" ? (
        <FieldLoadingPlan
          rows={shown.map((row) => ({
            id: row.id,
            blNumber: row.blNumber,
            client: row.client,
            consignee: row.consignee,
            locationKey: row.locationKey,
            location: row.location,
            destination: row.destination,
            containers: row.containers,
            containerLabels: row.containerLabels,
            containerReservations: row.containerReservations,
            specialTags: row.specialTags,
            containerBadge: row.containerBadge,
            doDate: row.doDate ? formatDisplayDate(row.doDate) : null,
            daysWaiting: row.daysWaiting,
            late: row.late,
            entryNumber: row.entryNumber,
            portDate: row.portDate,
            portEstimated: row.portEstimated,
          }))}
          staff={staff}
          trucks={trucks}
          allowedOwners={ownFleet.allowedTruckOwners}
          today={today}
          back={back}
          canConfirm={canConfirm}
          printQuery={printParams.toString()}
        />
      ) : tab === "gateout" ? (
        <GateOutBoard passes={shownPasses} canConfirm={canConfirm} canDecideTruck={canDecideTruck} canEdit={canEdit} staff={staff} trucks={trucks} allowedOwners={ownFleet.allowedTruckOwners} back={back} printQuery={printParams.toString()} />
      ) : (
        <div className="table-scroll">
          {tab === "awaiting" ? (
            <table>
              <thead>
                <tr>
                  <th>BL</th>
                  <th>Client</th>
                  <th>Consignee</th>
                  <th>Location</th>
                  <th>Destination</th>
                  <th>Containers</th>
                  <th>Discharge / Gate in</th>
                  <th>Entry no</th>
                  <th>Missing</th>
                  <th>Waiting since</th>
                  <th>Days waiting</th>
                  <th>Shipping line</th>
                  <th>Last follow-up</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const latest = row.followUps[0];
                  return (
                    <tr key={row.id} className={loadingLate(row.waitingSince ? daysSinceDo(row.waitingSince, today) : null) ? "priority" : undefined}>
                      <td>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</td>
                      <td>{row.client}</td>
                      <td>{row.consignee}</td>
                      <td>{row.locationKey === "unassigned" ? "—" : row.location}</td>
                      <td className="destination-cell">{row.destination}</td>
                      <td>
                        <ContainerSummaryText text={row.containerText} />
                        {Object.entries(row.specialTags || {}).map(([number, label]) => <div key={number}>{number} <SpecialCargoTag label={label} /></div>)}
                        {Object.entries(row.containerReservations).map(([number, name]) => <div key={number}><span className="pill amber">Reserved · {number} · {name}</span></div>)}
                      </td>
                      <td><EstDate value={row.portDate} estimated={row.portEstimated} /></td>
                      <td>{row.entryNumber || "—"}</td>
                      <td>{row.missing === "entry" ? <span className="pill red">Entry</span> : <span className="pill amber">D.O.</span>}</td>
                      <td>{formatDisplayDate(row.waitingSince)}</td>
                      <td>{row.waitingSince ? daysSinceDo(row.waitingSince, today) ?? "—" : "—"}</td>
                      <td>{row.shippingLine || "—"}</td>
                      <td>
                        {latest ? (
                          <>
                            <div>{latest.chasedByName} · {formatNairobiDateTime(latest.chasedAt)}</div>
                            <div>{latest.note}</div>
                          </>
                        ) : "—"}
                        {row.followUps.length > 1 ? (
                          <details>
                            <summary className="muted">History ({row.followUps.length})</summary>
                            <ul>
                              {row.followUps.map((item) => (
                                <li key={item.id}>{item.chasedByName} · {formatNairobiDateTime(item.chasedAt)} · {item.note}</li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                      </td>
                      <td>
                        {canConfirm ? (
                          <FieldInlineForm label="Log follow-up" saveLabel="Save follow-up" action="/api/field-loading" context={`${row.blNumber} · ${row.consignee}`} hidden={[{ name: "action", value: "follow-up" }, { name: "blId", value: row.id }, { name: "back", value: back }]}>
                            <label className="field">When
                              <input type="datetime-local" name="chasedAt" required defaultValue={chasedAtDefault} />
                            </label>
                            <label className="field">Who chased
                              <input name="chasedByName" required defaultValue={user.name} />
                            </label>
                            <label className="field">Note
                              <input name="note" required minLength={3} maxLength={240} placeholder="What was said" />
                            </label>
                          </FieldInlineForm>
                        ) : <span className="muted">View only</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <DeliveredTable rows={shown} canUndo={canUndo} canEdit={canEdit} staff={staff} trucks={trucks} back={back} done={gateDone} />
          )}
        </div>
      )}
      {tab === "pending" && canUndo ? shown.filter((row) => row.loadedByName).map((row) => (
        <ConfirmForm key={row.id} action="/api/field-loading" subject={`${row.blNumber} · ${row.consignee}`}>
          <input type="hidden" name="action" value="undo" />
          <input type="hidden" name="blId" value={row.id} />
          <input type="hidden" name="back" value={back} />
          <button className="btn secondary tiny" type="submit" value="Undo loading">Undo partial {row.blNumber}</button>
        </ConfirmForm>
      )) : null}
      {tab !== "pending" && tab !== "gateout" && !shown.length && !notices.length ? <p className="muted">{tab === "delivered" ? "No delivered loads match." : "No files are waiting on a D.O. or an entry."}</p> : null}
      {tab === "pending" && !shown.length && !notices.length ? <p className="muted">No files are waiting to load.</p> : null}
      {tab === "gateout" && !shownPasses.length && !notices.length ? <p className="muted">No loading plans are waiting for Gate Out.</p> : null}
      {tab === "awaiting" ? <p className="muted">A row is red when the entry or the D.O., whichever came first, is more than 2 days old. When the missing piece is saved, the file moves to Pending Loading.</p> : null}
      {tab === "pending" ? <p className="muted">A row older than 2 days since the D.O. is highlighted. Pending Loading needs a registered entry and a D.O. Issued tick, the same issued files as Delivery Order. The menu count is how many are waiting to load.</p> : null}
      {tab === "gateout" ? <p className="muted">Printing or reprinting the gate pass does not mark anything delivered. Confirm Gate Out after the loading team has finished.</p> : null}
    </>
  );
}

function DeliveredTable({ rows, canUndo, canEdit, staff, trucks, back, done }: { rows: FieldQueueRow[]; canUndo: boolean; canEdit: boolean; staff: { id: string; name: string }[]; trucks: { id: string; plate: string; label: string }[]; back: string; done: FieldGatePassView[] }) {
  return (
    <>
      {done.length ? (
        <div className="gate-pass-list">
          <h2>Completed gate passes</h2>
          {done.map((pass) => (
            <section key={pass.id} className="section gate-pass">
              <p className="label">{pass.reference}</p>
              <h2>{pass.location}</h2>
              <p className="muted">{pass.preparedByName} · {formatNairobiDateTime(pass.preparedAt)} · {pass.lines.length} {pass.lines.length === 1 ? "line" : "lines"}</p>
              <GatePassActions id={pass.id} reference={pass.reference} fileName={pass.fileName} />
            </section>
          ))}
        </div>
      ) : null}
      <table>
        <thead>
          <tr>
            <th>BL no</th>
            <th>Client</th>
            <th>Consignee</th>
            <th>Location</th>
            <th>Destination</th>
            <th>Containers</th>
            <th>Discharge / Gate in</th>
            <th>Loading date</th>
            <th>Loaded by</th>
            <th>Trucks</th>
            <th>Driver Number</th>
            <th>Transport company</th>
            <th>Notes</th>
            <th>Confirmed by</th>
            <th>Confirmed at</th>
            <th>Gate pass</th>
            {canUndo || canEdit ? <th></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</td>
              <td>{row.client}</td>
              <td>{row.consignee}</td>
              <td>{row.locationKey === "unassigned" ? "—" : row.location}</td>
              <td className="destination-cell">{row.destination}</td>
              <td>
                <ContainerSummaryText text={row.containerText} />
                {Object.entries(row.specialTags || {}).map(([number, label]) => <div key={number}>{number} <SpecialCargoTag label={label} /></div>)}
                {Object.entries(row.containerReservations).map(([number, name]) => <div key={number}><span className="pill amber">Reserved · {number} · {name}</span></div>)}
              </td>
              <td><EstDate value={row.portDate} estimated={row.portEstimated} /></td>
              <td>{formatDisplayDate(row.loadedOn)}</td>
              <td>{row.loadedByName || "—"}</td>
              <td>{row.truckLines.length ? row.truckLines.map((line, index) => <div key={`${line.plate}-${index}`}><TruckRecord {...line} /></div>) : (row.trucks || "—")}</td>
              <td>{row.truckLines.length ? row.truckLines.map((line, index) => <div key={`${line.plate}-phone-${index}`}><DriverPhone phone={line.driverPhone} /></div>) : "—"}</td>
              <td>{row.transportCompany || "—"}</td>
              <td>{row.notes || "—"}</td>
              <td>{row.confirmedByName || "—"}</td>
              <td>{row.confirmedAt ? formatNairobiDateTime(row.confirmedAt) : "—"}</td>
              <td>{row.gatePassId ? <GatePassActions id={row.gatePassId} reference={row.gatePassReference} fileName={row.gatePassFileName} /> : "—"}</td>
              {canUndo || canEdit ? (
                <td>
                  {canEdit ? row.editLines.map((line) => (
                    <FieldLoadingEdit
                      key={line.lineId}
                      line={line}
                      label={`${row.blNumber} · ${line.container || "Loose cargo"}`}
                      back={back}
                      staff={staff}
                      trucks={trucks}
                      missingPhone={!line.driverPhone || line.driverPhone === "—"}
                    />
                  )) : null}
                  {canUndo ? (
                    <ConfirmForm action="/api/field-loading" subject={`${row.blNumber} · ${row.consignee}`}>
                      <input type="hidden" name="action" value="undo" />
                      <input type="hidden" name="blId" value={row.id} />
                      <input type="hidden" name="back" value={back} />
                      <button className="btn secondary tiny" type="submit" value="Undo loading">Undo</button>
                    </ConfirmForm>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
