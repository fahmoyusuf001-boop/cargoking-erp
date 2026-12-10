import Link from "next/link";
import { BulkDeleteForm, SelectAll } from "@/components/bulk-delete";
import { Tabs } from "@/components/tabs";
import { isSuperAdmin } from "@/lib/account-guards";
import { can, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { pendingDeleteBlIds } from "@/server/flow-store";
import { listUpdates } from "@/server/office-store";
import { formatDisplayDate } from "@/lib/dates";
import { dangerousTag, plugLabel, statementClientTabs, storageHoldLabel } from "@/lib/office";
import { getSettings } from "@/server/queries";

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string; q?: string; client?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) {
    return <section className="section"><h1>Updates is for the updates team.</h1></section>;
  }
  const query = await searchParams;
  const tab = query.tab === "registered" ? "registered" : query.tab === "gated" ? "gated" : query.tab === "discharged" ? "discharged" : query.tab === "awaiting" ? "awaiting" : "all";
  const [all, awaiting, discharged, gated, registered] = await Promise.all([
    listUpdates(user, "all"),
    listUpdates(user, "awaiting"),
    listUpdates(user, "discharged"),
    listUpdates(user, "gated"),
    listUpdates(user, "registered"),
  ]);
  const { rows, today } = tab === "awaiting" ? awaiting : tab === "discharged" ? discharged : tab === "gated" ? gated : tab === "registered" ? registered : all;
  const requested = new Set(await pendingDeleteBlIds());
  const settings = await getSettings();
  const q = (query.q || "").trim().toLowerCase();
  const visible = q ? rows.filter((row) => `${row.blNumber} ${row.consigneeName} ${row.goodsDescription} ${row.vessel} ${row.voyage} ${row.shippingLine}`.toLowerCase().includes(q)) : rows;
  const client = (query.client || "all").trim();
  const shown = client.toLowerCase() === "all" ? visible : visible.filter((row) => row.clientLabel.toUpperCase() === client.toUpperCase());
  const clientHref = (next: string) => {
    const params = new URLSearchParams();
    if (tab !== "all") params.set("tab", tab);
    if (next !== "all") params.set("client", next);
    const text = params.toString();
    return text ? `/updates?${text}` : "/updates";
  };
  const editable = can(user, "CLEARING", "edit");
  const bulk = isSuperAdmin(user) ? "erase" : isAdmin(user) ? "request" : null;
  const backParams = new URLSearchParams();
  if (tab !== "all") backParams.set("tab", tab);
  if (query.q) backParams.set("q", query.q);
  if (client.toLowerCase() !== "all") backParams.set("client", client);
  const back = backParams.toString() ? `/updates?${backParams.toString()}` : "/updates";
  const table = (
    <section className="section">
      <table>
        <thead>
          <tr>
            {bulk ? <th><SelectAll /> Select all</th> : null}
            <th>Received</th><th>Consignee</th><th>Client</th><th>BL</th><th>Description of Goods</th><th>Vessel</th><th>Cargo</th><th>ETA</th><th>Status</th><th>Storage</th><th></th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={row.id} className={row.priority ? "priority" : undefined}>
              {bulk ? <td><input className="bulk-file" type="checkbox" name="blId" value={row.id} aria-label={`Select ${row.blNumber}`} /></td> : null}
              <td>{formatDisplayDate(row.dateReceived)}</td>
              <td>{row.consigneeName}</td>
              <td>{row.clientLabel || "—"}</td>
              <td>
                <Link href={`/updates/${row.id}`}>{row.blNumber}</Link>
                {row.flags.length ? <span className={row.flags.some((flag) => flag.tone === "red") ? "pill red" : "pill amber"} title={row.flags.map((flag) => flag.text).join("\n")}>⚑</span> : null}
              </td>
              <td title={row.goodsDescription || "Not set"}>{(row.goodsDescription || "Not set").slice(0, 40)}{(row.goodsDescription || "").length > 40 ? "…" : ""}</td>
              <td>{row.vessel || "—"}{row.voyage ? ` / ${row.voyage}` : ""}{row.shippingLine ? ` · ${row.shippingLine}` : ""}{row.vesselCheck ? <div>{row.vesselCheck}</div> : null}</td>
              <td>
                {row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}
                {dangerousTag(row.dangerousCargo, row.imdgClass) ? <div className={`pill ${row.dangerousCargo === true ? "red" : "amber"}`}>{dangerousTag(row.dangerousCargo, row.imdgClass)}</div> : null}
                {row.openTop ? <div className="pill red">OPEN TOP</div> : null}
                {row.reefer ? <div className="pill red">REEFER</div> : null}
                {row.reefer ? <div>{plugLabel(row.plugDays, row.plugSince, settings.reeferPlugUsd)}</div> : null}
              </td>
              <td>{formatDisplayDate(row.eta)}</td>
              <td>{row.phase === "gated-in" ? "Gated in" : row.phase === "discharged" ? "Discharged" : "Awaiting discharge"}</td>
              <td>{storageHoldLabel({ dangerous: row.dangerousCargo, openTop: row.openTop }) || (row.storage ? <span className={`pill ${row.storage.tone === "green" ? "green" : row.storage.tone === "amber" ? "amber" : "red"}`}>{row.storage.daysLeft < 0 ? `${Math.abs(row.storage.daysLeft)} overdue` : `${row.storage.daysLeft}d left`}</span> : "—")}</td>
              <td>
                {requested.has(row.id) ? <span className="pill amber">Delete requested</span> : null}
                {row.entryRegistered ? <span className="pill green">Entry</span> : row.priority ? <span className="pill red">Priority</span> : row.discharged ? <span className="pill amber">Discharged</span> : <span className="pill amber">Awaiting</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length === 0 ? <p className="muted">No files in this list.</p> : null}
    </section>
  );
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Updates · {today}</p>
          <h1>{tab === "awaiting" ? "Awaiting discharge" : tab === "discharged" ? "Discharged" : tab === "gated" ? "Gated in" : tab === "registered" ? "Entry Registered" : "All files"}</h1>
          <p>Save a file without a gate-in date. Discharge comes first. Storage starts only when a container is gated in.</p>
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
          { href: "/updates?tab=gated", label: "Gated in", count: gated.rows.length, active: tab === "gated" },
          { href: "/updates?tab=registered", label: "Entry Registered", count: registered.rows.length, active: tab === "registered" },
        ]} />
        <form action="/updates" method="get">
          {tab !== "all" ? <input type="hidden" name="tab" value={tab} /> : null}
          <input name="q" placeholder="BL or consignee" defaultValue={query.q || ""} />
        </form>
      </div>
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
    </>
  );
}
