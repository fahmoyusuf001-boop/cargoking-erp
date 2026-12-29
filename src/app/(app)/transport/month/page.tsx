import Link from "next/link";
import { redirect } from "next/navigation";
import { DocLink, SheetLink } from "@/components/file-link";
import { TripPayTable } from "@/components/trip-pay";
import { TransportTabs } from "@/components/transport-tabs";
import { nairobiToday } from "@/lib/dates";
import { isSuperAdmin } from "@/lib/account-guards";
import { can, canChangeTripTruck, canDeleteTrip, canPayTransport, canRequestTripDelete, canRequestTripTruckChange, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OpenTruckTrips } from "@/components/open-truck-trips";
import { monthlyTrips } from "@/server/transport-store";
import { fuelPaidMap, pumpFuelMap } from "@/server/fuel-store";
import { fuelContainerKey, fuelPaidLabel, pumpFuelAccounted, pumpFuelPaymentMessage } from "@/lib/fuel-records";
import { openTripsForPlate } from "@/server/truck-performance-store";
import { pendingTripTruckChangeIds } from "@/server/trip-truck-change";
import { pendingTripDeleteIds } from "@/server/trip-delete";
import { payableTripRows } from "@/lib/trip-pay-rows";

function ksh(value: number) {
  return `KSh ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default async function MonthlyTripsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const month = query.month || nairobiToday().slice(0, 7);
  const report = await monthlyTrips(month, { client: query.client, truck: query.truck, owner: query.owner, destination: query.destination, bl: query.bl, status: "unpaid" });
  const fuelPaid = await fuelPaidMap();
  const pumpFuel = await pumpFuelMap();
  const fuelBadge = (container: string) => {
    const litres = fuelPaid[fuelContainerKey(container)];
    return litres ? fuelPaidLabel(litres) : "";
  };
  const pumpBlock = (row: { container: string; cargoType?: string; pumpFuelBlock?: string; blNumber: string; truck: string; paid: boolean; fuelPaid?: boolean; fuelLitres?: number | null; fuelPrice?: number | null; fuel: number }) => {
    if (row.paid) return "";
    if (row.cargoType === "LOOSE") return row.pumpFuelBlock || "";
    const summary = pumpFuel[fuelContainerKey(row.container)] || null;
    if (!summary || pumpFuelAccounted({ fuelPaid: row.fuelPaid, fuelLitres: row.fuelLitres, fuelPrice: row.fuelPrice, fuelTotal: row.fuel }, summary)) return "";
    return pumpFuelPaymentMessage(summary);
  };
  const openMatches = query.truck ? await openTripsForPlate(query.truck) : [];
  const kept = { month, client: query.client || "", truck: query.truck || "", destination: query.destination || "", bl: query.bl || "", status: "unpaid" };
  const exportQuery = new URLSearchParams({ ...kept, owner: query.owner || "" });
  const printHref = query.owner ? `/api/transport/statement?${exportQuery.toString()}` : "";
  const ownerHref = (owner: string) => {
    const params = new URLSearchParams(kept);
    params.set("owner", owner);
    return `/transport/month?${params.toString()}`;
  };
  const back = query.owner ? ownerHref(query.owner) : `/transport/month?${new URLSearchParams(kept).toString()}`;
  const tripIds = report.rows.map((row) => row.id);
  const pending = await pendingTripTruckChangeIds(tripIds);
  const pendingDelete = await pendingTripDeleteIds(tripIds);
  const tableRows = payableTripRows(report.rows, {
    fuelBadge: (container, cargoType) => cargoType === "LOOSE" ? "" : fuelBadge(container),
    pumpBlock,
    alertBl: report.alertBl,
    pending,
    pendingDelete,
  });
  const changeTruck = canChangeTripTruck(user);
  const requestTruck = canRequestTripTruckChange(user);
  const deleteTrip = canDeleteTrip(user);
  const requestDelete = canRequestTripDelete(user);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.warn ? <p className="warn">{query.warn}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Monthly trips</h1><p>{report.from.split("-").reverse().join("/")}–{report.to.split("-").reverse().join("/")}</p></div></div>
      <TransportTabs active="month" />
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
      </p>
      <OpenTruckTrips trips={openMatches} canClose={can(user, "TRANSPORT", "edit")} back={back} />
      {query.truck && !openMatches.length ? <p className="muted">No open trip for that truck.</p> : null}
      {query.truck ? (
        <TripPayTable
          canPay={canPayTransport(user)}
          canClose={can(user, "TRANSPORT", "edit")}
          canEdit={can(user, "TRANSPORT", "edit")}
          canOverrideMileageLock={isAdmin(user) || isSuperAdmin(user)}
          canChangeTruck={changeTruck}
          canRequestTruckChange={requestTruck}
          canDeleteTrip={deleteTrip}
          canRequestTripDelete={requestDelete}
          back={back}
          today={nairobiToday()}
          printHref={printHref || undefined}
          rows={tableRows}
        />
      ) : !query.owner ? (
        <>
        <table>
          <thead><tr><th>Transporter</th><th>Trips</th><th>Containers</th><th>Amount owed</th><th>PDF</th></tr></thead>
          <tbody>
            {report.groups.map((group) => (
              <tr key={group.key}>
                <td><Link href={ownerHref(group.owner)}>{group.owner}</Link></td>
                <td>{group.trips}</td>
                <td>{group.containers}</td>
                <td>{ksh(group.owed)}</td>
                <td><DocLink className="btn secondary tiny" href={`/api/transport/statement?${new URLSearchParams({ ...kept, owner: group.owner, status: "unpaid" }).toString()}`}>Print PDF</DocLink></td>
              </tr>
            ))}
          </tbody>
        </table>
        {report.rows.length ? (
          <TripPayTable
            canPay={canPayTransport(user)}
            canClose={can(user, "TRANSPORT", "edit")}
            canEdit={can(user, "TRANSPORT", "edit")}
            canOverrideMileageLock={isAdmin(user) || isSuperAdmin(user)}
            canChangeTruck={changeTruck}
            canRequestTruckChange={requestTruck}
            canDeleteTrip={deleteTrip}
            canRequestTripDelete={requestDelete}
            back={back}
            today={nairobiToday()}
            rows={tableRows}
          />
        ) : null}
        </>
      ) : (
        <>
        <p><Link href={`/transport/month?${new URLSearchParams(kept).toString()}`}>All owners</Link></p>
        <TripPayTable
          canPay={canPayTransport(user)}
          canClose={can(user, "TRANSPORT", "edit")}
          canEdit={can(user, "TRANSPORT", "edit")}
          canOverrideMileageLock={isAdmin(user) || isSuperAdmin(user)}
          canChangeTruck={changeTruck}
          canRequestTruckChange={requestTruck}
          canDeleteTrip={deleteTrip}
          canRequestTripDelete={requestDelete}
          back={back}
          today={nairobiToday()}
          printHref={printHref || undefined}
          rows={tableRows}
        />
        </>
      )}
      {(query.owner || query.truck) && !report.rows.length ? <p className="muted">No trips for this search in the selected month.</p> : null}
      {!query.owner && !query.truck && !report.groups.length ? <p className="muted">No trips loaded in this month.</p> : null}
    </>
  );
}
