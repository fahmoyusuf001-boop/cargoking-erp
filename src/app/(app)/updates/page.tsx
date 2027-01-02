import Link from "next/link";
import { Fragment } from "react";
import { BulkDeleteForm, SelectAll } from "@/components/bulk-delete";
import { EstimatedDischargeNote } from "@/components/est-date";
import { DocLink, SheetLink } from "@/components/file-link";
import { StationChange } from "@/components/station-change";
import { BlToggle, ContainerPanel, UpdatesAccordion } from "@/components/updates-containers";
import { Tabs } from "@/components/tabs";
import { isSuperAdmin } from "@/lib/account-guards";
import { can, canEditUpdates } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { pendingDeleteBlIds } from "@/server/flow-store";
import { SearchBanner } from "@/components/search-banner";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { specialCargoLabel } from "@/lib/transport-rates";
import { listUpdates, type UpdateRow } from "@/server/office-store";
import { searchInModule } from "@/server/module-search";
import { formatDisplayDate } from "@/lib/dates";
import { AUTO_MOVED_DISCHARGE_ALERT, blNumberFlag, containerKindLabel, dangerousTag, daysWaited, daysWaitedTone, isAutoMovedToDischarged, matchesUpdatesCargo, pendingEntryHeading, plugLabel, statementClientTabs, storageHoldLabel, updatesStage, type UpdatesListTab } from "@/lib/office";
import { showsEstimatedDischargeNote } from "@/lib/vessel-arrival";
import { getSettings } from "@/server/queries";

const TITLES: Record<UpdatesListTab, string> = {
  all: "All files",
  vessel: "Awaiting Vessel",
  discharge: "Awaiting Discharge",
  gate: "Discharged/Gate In",
  registered: "Entry Registered",
};

function readTab(value?: string): UpdatesListTab {
  if (value === "vessel") return "vessel";
  if (value === "discharge" || value === "awaiting") return "discharge";
  if (value === "gate" || value === "discharged" || value === "gated") return "gate";
  if (value === "registered") return "registered";
  return "all";
}

function stationGroups(rows: UpdateRow[]) {
  const order = ["CNT/PORT CLEARANCE", "MCT", "FOCUS", "AUT", "LPC"];
  const buckets = new Map<string, { heading: string; rows: UpdateRow[] }>();
  for (const row of rows) {
    const key = row.clearanceStation === "OTHER" ? `OTHER:${row.clearanceStationOther.toUpperCase()}` : row.clearanceStation;
    const current = buckets.get(key) ?? { heading: pendingEntryHeading(row.clearanceStation, row.clearanceStationOther), rows: [] };
    current.rows.push(row);
    current.rows.sort((a, b) => (a.dischargeDate || "9999-99-99").localeCompare(b.dischargeDate || "9999-99-99"));
    buckets.set(key, current);
  }
  const fixed = order.map((key) => buckets.get(key)).filter((group): group is { heading: string; rows: UpdateRow[] } => Boolean(group && group.rows.length));
  const rest = [...buckets.entries()]
    .filter(([key]) => !order.includes(key))
    .map(([, group]) => group)
    .filter((group) => group.rows.length)
    .sort((a, b) => a.heading.localeCompare(b.heading));
  return [...fixed, ...rest];
}

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string; q?: string; client?: string; find?: string; cargoType?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) {
    return <section className="section"><h1>Updates is for the updates team.</h1></section>;
  }
  const query = await searchParams;
  const find = (query.find || "").trim();
  const [notice, all, vessel, discharge, gate, registered, requestedIds, settings] = await Promise.all([
    find ? searchInModule(user, "updates", find) : Promise.resolve(null),
    listUpdates(user, "all"),
    listUpdates(user, "vessel"),
    listUpdates(user, "discharge"),
    listUpdates(user, "gate"),
    listUpdates(user, "registered"),
    pendingDeleteBlIds(),
    getSettings(),
  ]);
  const tab = notice?.tab ? readTab(notice.tab) : query.tab ? readTab(query.tab) : "gate";
  const lists = { all, vessel, discharge, gate, registered };
  const { rows, today } = lists[tab];
  const requested = new Set(requestedIds);
  const q = (query.q || "").trim().toLowerCase();
  const cargoType = (query.cargoType || "").trim().toUpperCase();
  const cargoFilter = cargoType === "LOOSE" || cargoType === "CONTAINERIZED" ? cargoType : "";
  const searched = q ? rows.filter((row) => `${row.blNumber} ${row.consigneeName} ${row.goodsDescription} ${row.vessel} ${row.voyage} ${row.shippingLine}`.toLowerCase().includes(q)) : rows;
  const visible = searched.filter((row) => matchesUpdatesCargo(row.cargoType, cargoFilter));
  const pin = notice?.pinId;
  const pinned = pin ? [...visible].sort((a, b) => Number(b.id === pin) - Number(a.id === pin)) : visible;
  const client = (query.client || "all").trim();
  const listed = client.toLowerCase() === "all" ? pinned : pinned.filter((row) => row.clientLabel.toUpperCase() === client.toUpperCase());
  const shown = pin ? [...listed].sort((a, b) => Number(b.id === pin) - Number(a.id === pin)) : listed;
  const updatesHref = (nextTab: string, nextClient = "all") => {
    const params = new URLSearchParams();
    params.set("tab", nextTab);
    if (query.q) params.set("q", query.q);
    if (cargoFilter) params.set("cargoType", cargoFilter);
    if (nextClient !== "all") params.set("client", nextClient);
    return `/updates?${params.toString()}`;
  };
  const clientHref = (next: string) => updatesHref(tab, next);
  const tabCount = (list: UpdateRow[]) => list.filter((row) => {
    const text = `${row.blNumber} ${row.consigneeName} ${row.goodsDescription} ${row.vessel} ${row.voyage} ${row.shippingLine}`.toLowerCase();
    return (!q || text.includes(q)) && matchesUpdatesCargo(row.cargoType, cargoFilter);
  }).length;
  const editor = canEditUpdates(user);
  const bulk = editor ? (isSuperAdmin(user) ? "erase" : "request") : null;
  const showDays = tab === "gate" || tab === "registered";
  const backParams = new URLSearchParams();
  backParams.set("tab", tab);
  if (query.q) backParams.set("q", query.q);
  if (cargoFilter) backParams.set("cargoType", cargoFilter);
  if (client.toLowerCase() !== "all") backParams.set("client", client);
  const back = backParams.toString() ? `/updates?${backParams.toString()}` : "/updates";
  const stageName = (row: UpdateRow) => {
    const stage = updatesStage({ entryNumber: row.entryNumber, eta: row.eta, dischargeDate: row.dischargeDate, gateInDate: row.gateInDate, today });
    return stage === "registered" ? "Entry registered" : stage === "gate" ? "Discharged/Gate In" : stage === "vessel" ? "Awaiting vessel" : stage === "discharge" ? "Awaiting discharge" : "New file";
  };
  const columns = (bulk ? 1 : 0) + 12 + (showDays ? 1 : 0);
  const dataRow = (row: UpdateRow) => (
    <Fragment key={row.id}>
    <tr className={[row.priority ? "priority" : "", row.id === pin ? "pin" : ""].filter(Boolean).join(" ") || undefined}>
      {bulk ? <td><input className="bulk-file" type="checkbox" name="blId" value={row.id} aria-label={`Select ${row.blNumber}`} /></td> : null}
      <td>{formatDisplayDate(row.dateReceived)}</td>
      <td>{row.consigneeName}</td>
      <td>{row.clientLabel || "—"}</td>
      <td>
        {tab === "gate" && isAutoMovedToDischarged({ entryNumber: row.entryNumber, eta: row.eta, dischargeDate: row.dischargeDate, today }) ? <div className="pill red">{AUTO_MOVED_DISCHARGE_ALERT}</div> : null}
        <BlToggle id={row.id} blNumber={row.blNumber} containers={row.containers} />
        {(() => {
          const flag = blNumberFlag(row.blNumber, row.consigneeName, row.clientKey, row.clientOther);
          return flag ? <span className={flag.tone === "red" ? "pill red" : "pill amber"} title={flag.text}>{flag.label}</span> : null;
        })()}
        {editor ? <Link href={`/updates/${row.id}`}>Edit</Link> : null}
        {row.flags.length ? <span className={row.flags.some((flag) => flag.tone === "red") ? "pill red" : "pill amber"} title={row.flags.map((flag) => flag.text).join("\n")}>⚑</span> : null}
      </td>
      <td title={row.goodsDescription || "Not set"}>{(row.goodsDescription || "Not set").slice(0, 40)}{(row.goodsDescription || "").length > 40 ? "…" : ""}</td>
      <td>{row.vessel || "—"}{row.voyage ? ` / ${row.voyage}` : ""}{row.shippingLine ? ` · ${row.shippingLine}` : ""}{row.vesselCheck ? <div>{row.vesselCheck}</div> : null}{row.vesselArrival ? <div>{row.vesselArrival}</div> : null}</td>
      <td>
        {row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}
        {dangerousTag(row.dangerousCargo, row.imdgClass) ? <div className={`pill ${row.dangerousCargo === true ? "red" : "amber"}`}>{dangerousTag(row.dangerousCargo, row.imdgClass)}</div> : null}
        {row.openTop ? <div className="pill red">OPEN TOP</div> : null}
        {row.reefer ? <div className="pill red">REEFER</div> : null}
        {row.reefer ? <div>{plugLabel(row.plugDays, row.plugSince, settings.reeferPlugUsd)}</div> : null}
      </td>
      <td>{formatDisplayDate(row.eta)}</td>
      <td>
        {stageName(row)}{tab === "gate" && row.containerCount > 0 ? <div>{row.dischargedCount} of {row.containerCount} discharged</div> : null}
        <EstimatedDischargeNote show={showsEstimatedDischargeNote(row)} />
      </td>
      <td>{storageHoldLabel({ dangerous: row.dangerousCargo, types: row.containers.map((container) => container.kind) }) || (row.storage ? <span className={`pill ${row.storage.tone === "green" ? "green" : row.storage.tone === "amber" ? "amber" : "red"}`}>{row.storage.daysLeft < 0 ? `${Math.abs(row.storage.daysLeft)} overdue` : `${row.storage.daysLeft}d left`}</span> : "—")}{row.gateEstimated ? <> <span className="pill amber">Est.</span></> : null}</td>
      <td>
        {requested.has(row.id) ? <span className="pill amber">Delete requested</span> : null}
        {row.entryRegistered ? <span className="pill green">Entry</span> : null}
      </td>
      {showDays ? <td>{(() => {
        const start = row.dischargeDate;
        if (!start) return "—";
        const end = tab === "registered" ? (row.entryRegisteredAt || null) : today;
        const days = daysWaited(start, end);
        if (days == null) return null;
        const tone = daysWaitedTone(days);
        return <>{tone ? <span className={`pill ${tone}`}>{days}</span> : days}{row.dischargeEstimated ? <> <span className="pill amber">Est.</span></> : null}</>;
      })()}</td> : null}
      <td>
        {row.clearanceLabel}
        {tab === "gate" && editor ? <StationChange blId={row.id} blNumber={row.blNumber} station={row.clearanceStation} other={row.clearanceStationOther} /> : null}
      </td>
    </tr>
    <ContainerPanel
      id={row.id}
      colSpan={columns}
      containers={row.containers.map((container) => ({
        number: container.number,
        sizeType: `${container.size} ${containerKindLabel(container.kind)}`,
        tag: specialCargoLabel({ transportType: container.transportType, containerType: container.kind, dg: container.dg, dangerousCargo: row.dangerousCargo }),
        discharge: `${formatDisplayDate(container.dischargeDate)}${container.dischargeEstimated ? " Est." : ""}`,
        gateIn: container.gatedInDate ? `${formatDisplayDate(container.gatedInDate)}${container.gateEstimated ? " Est." : ""}` : "",
      }))}
    />
    </Fragment>
  );
  const body = tab === "gate"
    ? stationGroups(shown).flatMap((group) => [
        <tr className="station-head" key={group.heading}><td colSpan={columns}><b>{group.heading}</b> <span className="count">{group.rows.length}</span></td></tr>,
        ...group.rows.map(dataRow),
      ])
    : shown.map(dataRow);
  const table = (
    <section className="section">
      <table>
        <thead>
          <tr>
            {bulk ? <th><SelectAll /> Select all</th> : null}
            <th>Received</th><th>Consignee</th><th>Client</th><th>BL</th><th>Description of Goods</th><th>Vessel</th><th>Cargo</th><th>ETA</th><th>Status</th><th>Storage</th><th></th>{showDays ? <th>{tab === "registered" ? "Days to entry" : "Days since discharge"}</th> : null}<th>Station of Clearance</th>
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
      {shown.length === 0 ? <p className="muted">No files in this list.</p> : null}
    </section>
  );
  return (
    <UpdatesAccordion>
      <SpecialCargoBanner />
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      <div className="page-head">
        <div>
          <p className="label">Updates · {today}</p>
          <h1>{TITLES[tab]} {editor ? null : <span className="pill ink">Read only</span>}</h1>
          <p>A new file stays on All files until its ETA or a container discharge date shows where it belongs. It moves from Awaiting Vessel to Awaiting Discharge five days before the ETA. Two days after the ETA, a file with no discharge date moves to Discharged/Gate In until the actual discharge date is recorded. An entry number finishes it on Entry Registered.</p>
        </div>
        <div className="row">
          {editor ? <Link className="btn" href="/updates/new">New file</Link> : null}
          <SheetLink className="btn secondary" href={`/api/export/updates?tab=${tab}&format=xlsx`}>Excel</SheetLink>
          <DocLink className="btn secondary" href={`/api/export/updates?tab=${tab}&format=pdf`}>PDF</DocLink>
          {tab === "discharge" || tab === "gate" ? <DocLink className="btn secondary" href={`/api/export/updates/report?tab=${tab}&q=${encodeURIComponent(query.q || "")}&client=${encodeURIComponent(client)}&cargoType=${encodeURIComponent(cargoFilter)}`}>Print PDF</DocLink> : null}
        </div>
      </div>
      <div className="row">
        <Tabs tabs={[
          { href: updatesHref("all"), label: "All files", count: tabCount(all.rows), active: tab === "all" },
          { href: updatesHref("vessel"), label: "Awaiting Vessel", count: tabCount(vessel.rows), active: tab === "vessel" },
          { href: updatesHref("discharge"), label: "Awaiting Discharge", count: tabCount(discharge.rows), active: tab === "discharge" },
          { href: updatesHref("gate"), label: "Discharged/Gate In", count: tabCount(gate.rows), active: tab === "gate" },
          { href: updatesHref("registered"), label: "Entry Registered", count: tabCount(registered.rows), active: tab === "registered" },
        ]} />
        <form className="updates-search" action="/updates" method="get">
          <input type="hidden" name="tab" value={tab} />
          {client.toLowerCase() !== "all" ? <input type="hidden" name="client" value={client} /> : null}
          {cargoFilter ? <input type="hidden" name="cargoType" value={cargoFilter} /> : null}
          <input className="pill-search" name="q" placeholder="BL or consignee" defaultValue={query.q || ""} />
        </form>
      </div>
      <form className="row" action="/updates" method="get">
        <input type="hidden" name="tab" value={tab} />
        {client.toLowerCase() !== "all" ? <input type="hidden" name="client" value={client} /> : null}
        {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
        <label className="field">Type of Cargo
          <select name="cargoType" defaultValue={cargoFilter}>
            <option value="">All cargo</option>
            <option value="CONTAINERIZED">Containerized Cargo</option>
            <option value="LOOSE">Loose Cargo</option>
          </select>
        </label>
        <button className="btn" type="submit">Display</button>
      </form>
      <Tabs tabs={[
        { href: clientHref("all"), label: "All my clients", count: visible.length, active: client.toLowerCase() === "all" },
        ...statementClientTabs(visible.map((row) => row.clientLabel)).map((label) => ({
          href: clientHref(label),
          label,
          count: visible.filter((row) => row.clientLabel.toUpperCase() === label.toUpperCase()).length,
          active: client.toUpperCase() === label.toUpperCase(),
        })),
      ]} />
      {bulk ? <BulkDeleteForm mode={bulk} back={back}>{table}</BulkDeleteForm> : table}
    </UpdatesAccordion>
  );
}
