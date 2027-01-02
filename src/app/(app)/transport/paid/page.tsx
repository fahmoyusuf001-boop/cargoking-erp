import Link from "next/link";
import { redirect } from "next/navigation";
import { DocLink, SheetLink } from "@/components/file-link";
import { TransportTabs } from "@/components/transport-tabs";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { formatDisplayDate, nairobiToday } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { paidTripGroups, paymentModeLabel } from "@/lib/transport";
import { getCurrentUser } from "@/lib/session";
import { monthlyTrips } from "@/server/transport-store";
import { fuelPaidMap } from "@/server/fuel-store";
import { fuelContainerKey, fuelPaidLabel } from "@/lib/fuel-records";

function ksh(value: number) {
  return `KSh ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default async function PaidTripsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const month = query.month || nairobiToday().slice(0, 7);
  const filters = { client: query.client || "", truck: query.truck || "", owner: query.owner || "", destination: query.destination || "", bl: query.bl || "", status: "paid" };
  const report = await monthlyTrips(month, filters);
  const fuelPaid = await fuelPaidMap();
  const kept = { month, client: filters.client, truck: filters.truck, destination: filters.destination, bl: filters.bl, status: "paid" };
  const exportQuery = new URLSearchParams({ ...kept, owner: filters.owner });
  const ownerHref = (owner: string) => {
    const params = new URLSearchParams(kept);
    params.set("owner", owner);
    return `/transport/paid?${params.toString()}`;
  };
  const groups = paidTripGroups(report.rows);
  const total = report.rows.reduce((sum, row) => sum + row.paidAmount, 0);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Paid trips</h1><p>{report.from.split("-").reverse().join("/")}–{report.to.split("-").reverse().join("/")}</p></div></div>
      <TransportTabs active="paid" />
      <form className="form-grid" method="get">
        <label className="field">Month<input type="month" name="month" defaultValue={month} /></label>
        <label className="field">Client<input name="client" defaultValue={query.client || ""} /></label>
        <label className="field">Truck<input name="truck" defaultValue={query.truck || ""} /></label>
        <label className="field">Owner<input name="owner" defaultValue={query.owner || ""} /></label>
        <label className="field">Destination<input name="destination" defaultValue={query.destination || ""} /></label>
        <label className="field">BL<input name="bl" defaultValue={query.bl || ""} /></label>
        <button className="btn" type="submit">Show</button>
      </form>
      <p>
        <SheetLink className="btn ghost" href={`/api/transport/export?${exportQuery}`}>Excel</SheetLink>
        {" "}
        <DocLink className="btn secondary" href={`/api/transport/statement?${exportQuery}`}>Print PDF</DocLink>
      </p>
      {!query.owner ? (
        <table>
          <thead><tr><th>Transporter</th><th>Trips</th><th>Containers</th><th>Amount Paid</th><th>PDF</th></tr></thead>
          <tbody>
            {groups.map((group) => (
              <tr key={group.key}>
                <td><Link href={ownerHref(group.owner)}>{group.owner}</Link></td>
                <td>{group.trips}</td>
                <td>{group.containers}</td>
                <td>{ksh(group.paid)}</td>
                <td><DocLink className="btn secondary tiny" href={`/api/transport/statement?${new URLSearchParams({ ...kept, owner: group.owner }).toString()}`}>Print PDF</DocLink></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <p><Link href={`/transport/paid?${new URLSearchParams(kept).toString()}`}>All owners</Link></p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Loaded</th><th>Truck</th><th>Container</th><th>Empty return</th><th>BL</th><th>Client</th><th>Owner</th><th>Destination</th><th>Driver Mileage</th><th>Amount paid</th><th>Paid date</th><th>Mode</th><th>Reference</th><th>Proof</th><th>Paid by</th></tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.date || "—"}</td>
                    <td>{row.truckLabel}</td>
                    <td><span className="pill ink">{row.cargoType === "LOOSE" ? "Loose Cargo" : "Containerized"}</span> {row.container}<SpecialCargoTag label={row.specialTag} />{row.rateNote ? <small style={{ display: "block" }}>{row.rateNote}</small> : null}{row.cargoType !== "LOOSE" && fuelPaid[fuelContainerKey(row.container)] ? <span className="pill green"> {fuelPaidLabel(fuelPaid[fuelContainerKey(row.container)])}</span> : null}</td>
                    <td>{row.cargoType === "LOOSE" ? "N/A (Loose Cargo)" : row.emptyReturn}</td>
                    <td>{row.blNumber}{row.cargoType === "LOOSE" && row.loadNote ? ` · ${row.loadNote}` : ""}{row.containerBadge ? ` ${row.containerBadge}` : ""}</td>
                    <td>{row.client}</td>
                    <td>{row.owner}</td>
                    <td>{row.destination}</td>
                    <td>{row.driverMileage ? ksh(row.driverMileageAmount) : "No"}</td>
                    <td>{ksh(row.paidAmount)}</td>
                    <td>{formatDisplayDate(row.paidOn)}</td>
                    <td>{row.mode ? paymentModeLabel(row.mode) : "—"}</td>
                    <td>{row.reference || "—"}</td>
                    <td>{row.proofBatchId ? <DocLink href={`/api/transport/payment-proof/${row.proofBatchId}`}>View</DocLink> : "—"}</td>
                    <td>{row.paidBy || "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={9}>Total</td><td>{ksh(total)}</td><td colSpan={5}></td></tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      {!query.owner && !groups.length ? <p className="muted">No paid trips in this month.</p> : null}
      {query.owner && !report.rows.length ? <p className="muted">No paid trips for this search in the selected month.</p> : null}
    </>
  );
}
