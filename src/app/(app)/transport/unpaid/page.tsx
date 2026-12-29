import { redirect } from "next/navigation";
import { TripPayTable } from "@/components/trip-pay";
import { TransportTabs } from "@/components/transport-tabs";
import { nairobiToday } from "@/lib/dates";
import { isSuperAdmin } from "@/lib/account-guards";
import { can, canChangeTripTruck, canDeleteTrip, canPayTransport, canRequestTripDelete, canRequestTripTruckChange, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { monthlyTrips } from "@/server/transport-store";
import { fuelPaidMap, pumpFuelMap } from "@/server/fuel-store";
import { fuelContainerKey, fuelPaidLabel, pumpFuelAccounted, pumpFuelPaymentMessage } from "@/lib/fuel-records";
import { pendingTripTruckChangeIds } from "@/server/trip-truck-change";
import { pendingTripDeleteIds } from "@/server/trip-delete";
import { payableTripRows } from "@/lib/trip-pay-rows";

export default async function UnpaidTripsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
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
  const kept = { month, client: query.client || "", truck: query.truck || "", owner: query.owner || "", destination: query.destination || "", bl: query.bl || "" };
  const back = `/transport/unpaid?${new URLSearchParams(kept).toString()}`;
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
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.warn ? <p className="warn">{query.warn}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Unpaid trips</h1><p>{report.from.split("-").reverse().join("/")}–{report.to.split("-").reverse().join("/")}</p></div></div>
      <TransportTabs active="unpaid" />
      <form className="form-grid" method="get">
        <label className="field">Month<input type="month" name="month" defaultValue={month} /></label>
        <label className="field">Client<input name="client" defaultValue={query.client || ""} /></label>
        <label className="field">Truck<input name="truck" defaultValue={query.truck || ""} /></label>
        <label className="field">Owner<input name="owner" defaultValue={query.owner || ""} /></label>
        <label className="field">Destination<input name="destination" defaultValue={query.destination || ""} /></label>
        <label className="field">BL<input name="bl" defaultValue={query.bl || ""} /></label>
        <button className="btn" type="submit">Show</button>
      </form>
      <TripPayTable
        canPay={canPayTransport(user)}
        canClose={can(user, "TRANSPORT", "edit")}
        canEdit={can(user, "TRANSPORT", "edit")}
        canOverrideMileageLock={isAdmin(user) || isSuperAdmin(user)}
        canChangeTruck={canChangeTripTruck(user)}
        canRequestTruckChange={canRequestTripTruckChange(user)}
        canDeleteTrip={canDeleteTrip(user)}
        canRequestTripDelete={canRequestTripDelete(user)}
        back={back}
        today={nairobiToday()}
        rows={tableRows}
      />
      {!report.rows.length ? <p className="muted">No unpaid trips in this month.</p> : null}
    </>
  );
}
