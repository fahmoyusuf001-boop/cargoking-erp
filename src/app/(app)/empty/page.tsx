import Link from "next/link";
import { redirect } from "next/navigation";
import { Tabs } from "@/components/tabs";
import { formatDisplayDate, formatNairobiStamp } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { SearchBanner } from "@/components/search-banner";
import { emptyBoard } from "@/server/transport-store";
import { searchInModule } from "@/server/module-search";
import { fieldConsigneeName } from "@/lib/field-loading";

export default async function EmptyPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string; find?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "EMPTY", "view")) redirect("/");
  const query = await searchParams;
  const [notice, board] = await Promise.all([
    query.find ? searchInModule(user, "empty", query.find) : Promise.resolve(null),
    emptyBoard(user),
  ]);
  const tab = query.tab === "confirmed" || query.tab === "release" || query.tab === "alerts" ? query.tab : "fresh";
  const openAlerts = board.alerts.filter((alert) => alert.status === "OPEN").length;
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      <div className="page-head">
        <div>
          <p className="label">Empty Return</p>
          <h1>{tab === "confirmed" ? "Empty return confirmed" : tab === "release" ? "Guarantee release" : tab === "alerts" ? "Alerts" : "Fresh loading"}</h1>
          <p>A file appears here once its first trip is saved. Existing returns stay on the list. There are no payment columns on this module.</p>
        </div>
      </div>
      <Tabs tabs={[
        { href: "/empty", label: "Fresh loading", count: board.fresh.length, active: tab === "fresh" },
        { href: "/empty?tab=confirmed", label: "Empty return confirmed", count: board.confirmed.length, active: tab === "confirmed" },
        { href: "/empty?tab=release", label: "Guarantee release", count: board.release.length, active: tab === "release" },
        { href: "/empty?tab=alerts", label: "Alerts", count: openAlerts, active: tab === "alerts" },
      ]} />
      {tab === "alerts" ? (
        <table>
          <thead><tr><th>When</th><th>BL</th><th>Consignee</th><th>Alert</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {board.alerts.map((alert) => (
              <tr key={alert.id}>
                <td>{formatNairobiStamp(alert.createdAt)}</td>
                <td>{alert.bl ? <Link href={`/empty/${alert.bl.id}`}>{alert.bl.blNumber}</Link> : "—"}</td>
                <td>{fieldConsigneeName(alert.bl?.consignee?.name)}</td>
                <td>{alert.kind === "DETENTION" ? <span className="flash bad">{alert.message}</span> : alert.message}</td>
                <td><span className={`pill ${alert.status === "OPEN" ? "amber" : "green"}`}>{alert.status === "OPEN" ? "Open" : "Resolved"}</span></td>
                <td>{alert.status === "OPEN" && can(user, "EMPTY", "edit") ? <form action="/api/empty/alert" method="post"><input type="hidden" name="id" value={alert.id} /><button className="btn secondary tiny" type="submit">Resolve</button></form> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table>
          <thead><tr><th></th><th>Client</th><th>Consignee</th><th>BL</th><th>Shipping line</th><th>Returned</th><th>Guarantee expiry</th></tr></thead>
          <tbody>
            {(tab === "confirmed" ? board.confirmed : tab === "release" ? board.release : board.fresh).map((row) => (
              <tr key={row.id}>
                <td>{board.openAlerts.has(row.id) ? <span title="This file has an empty-return alert. check Alerts tab">⚠️</span> : null}</td>
                <td>{row.client}</td>
                <td>{fieldConsigneeName(row.consignee)}</td>
                <td><Link href={`/empty/${row.id}`}>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</Link></td>
                <td>{row.shippingLine}</td>
                <td>{row.progress}</td>
                <td>{row.guaranteeExpiry ? <span className={`pill ${row.tone}`}>{formatDisplayDate(row.guaranteeExpiry)}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
