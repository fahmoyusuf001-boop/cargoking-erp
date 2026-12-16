"use client";

import { useEffect, useMemo, useState } from "react";
import { addDays } from "@/lib/dates";
import Link from "next/link";
import { CONTAINER_MISSING, TRUCK_MISSING, TRUCK_OPEN, cityKey, containerShapeOk, destinationSuggestions, isNairobiDestination, normaliseContainer, ownTruck, rateOverridden, type DestinationCharge } from "@/lib/transport";

type Truck = { id: string; plate: string; type: string; open: boolean; owner: string; company: string; driverName: string; driverPhone: string; driverIdNo: string; driverLicence: string };
type Box = { id: string; number: string; raw: string; size: string; blNumber: string; consignee: string; client: string; total: number; loaded: number };

export function TripForm({ trucks, containers, charges, rates, canAddRate }: { trucks: Truck[]; containers: Box[]; charges: DestinationCharge[]; rates: { name: string; amount: number | null }[]; canAddRate: boolean }) {
  const [plate, setPlate] = useState("");
  const [container, setContainer] = useState("");
  const [destination, setDestination] = useState("");
  const [base, setBase] = useState("");
  const [loading, setLoading] = useState("");
  const [fieldWarn, setFieldWarn] = useState("");
  const [fuel, setFuel] = useState(false);
  const [extra, setExtra] = useState("");
  const truck = trucks.find((item) => item.plate.toUpperCase() === plate.replace(/\s+/g, "").toUpperCase());
  const box = containers.find((item) => item.number === normaliseContainer(container));
  const nairobi = !destination || isNairobiDestination(destination);
  const ideas = useMemo(() => destinationSuggestions(charges, destination, box?.client || ""), [charges, destination, box?.client]);
  const containerError = container && (!containerShapeOk(container) || !box) ? CONTAINER_MISSING : "";
  const truckError = plate && !truck ? TRUCK_MISSING : truck?.open ? TRUCK_OPEN : "";
  const due = loading ? addDays(loading, 14) : "";
  useEffect(() => {
    if (!container.trim() || !plate.trim() || !loading) {
      setFieldWarn("");
      return;
    }
    const handle = setTimeout(() => {
      const params = new URLSearchParams({ container, truck: plate, date: loading });
      fetch(`/api/transport/field-mismatch?${params.toString()}`)
        .then((response) => response.json())
        .then((body: { warning?: string }) => setFieldWarn(body.warning || ""))
        .catch(() => setFieldWarn(""));
    }, 400);
    return () => clearTimeout(handle);
  }, [container, plate, loading]);
  const own = truck ? ownTruck(truck.company) : false;
  const listed = rates.find((rate) => cityKey(rate.name) === cityKey(destination));
  const overridden = base !== "" && rateOverridden(listed?.amount, Number(base));
  return (
    <form className="form-grid" action="/api/transport/trip" method="post">
      <label className="field">Loading date
        <input type="date" name="loadingDate" required value={loading} onChange={(event) => setLoading(event.target.value)} />
      </label>
      <p className="muted">Payment due {due || "—"} (loading date + 14 days)</p>
      <label className="field">Container no.
        <input name="container" required value={container} onChange={(event) => setContainer(event.target.value)} autoCapitalize="characters" />
      </label>
      {containerError ? <p className="field-error" role="alert">{containerError}</p> : null}
      {box ? <p>BL {box.blNumber} · {box.size} · {box.consignee} · {box.loaded} of {box.total} loaded</p> : null}
      <input type="hidden" name="blLock" value={box ? `${box.blNumber}|${box.size}|${box.consignee}` : ""} />
      <label className="field">Truck
        <input name="truck" required list="trucks" value={plate} onChange={(event) => setPlate(event.target.value)} />
      </label>
      <datalist id="trucks">{trucks.map((item) => <option key={item.id} value={item.plate}>{item.type} · {item.owner}</option>)}</datalist>
      {truckError ? <p className="field-error" role="alert">{truckError}</p> : null}
      {fieldWarn ? <p className="warn" role="status">{fieldWarn} Saving is not blocked.</p> : null}
      <p>Owner {truck?.owner || "—"}</p>
      <label className="field">Driver name<input name="driverName" defaultValue={truck?.driverName || ""} key={truck?.id || "driver"} /></label>
      <label className="field">Driver ID<input name="driverIdNo" defaultValue={truck?.driverIdNo || ""} key={`${truck?.id || "id"}-id`} /></label>
      <label className="field">Licence no.<input name="driverLicence" defaultValue={truck?.driverLicence || ""} key={`${truck?.id || "id"}-lic`} /></label>
      <label className="field">Driver phone<input name="driverPhone" defaultValue={truck?.driverPhone || ""} key={`${truck?.id || "id"}-phone`} /></label>
      <label className="field">Destination
        <input name="destination" required list="destinations" value={destination} onChange={(event) => {
          const value = event.target.value;
          setDestination(value);
          setExtra("");
          const rate = rates.find((item) => cityKey(item.name) === cityKey(value));
          if (rate?.amount && rate.amount > 0) setBase(String(rate.amount));
        }} />
      </label>
      <datalist id="destinations">{rates.map((item) => <option key={item.name} value={item.name} />)}</datalist>
      {canAddRate ? <p><Link href="/transport/rates">Add a destination</Link></p> : null}
      {!nairobi ? (
        <>
          <div>
            <p>Previous charges for {destination}</p>
            {ideas.rows.length ? ideas.rows.slice(0, 6).map((row, index) => <p key={`${row.container}-${index}`}>{row.client} · {row.container} · KSh {row.amount.toLocaleString("en-KE")}</p>) : <p className="muted">No earlier charge for this destination.</p>}
          </div>
          <label className="field">Extra transport (KES)
            <input name="extraTransport" inputMode="decimal" required value={extra || (ideas.prefill ?? "")} onChange={(event) => setExtra(event.target.value)} />
          </label>
          {own ? <p>Cargoking Express Ltd trucks are not paid back.</p> : (
            <label className="field">Payable to transporter (KES)
              <input name="transporterExtra" inputMode="decimal" defaultValue={extra || ideas.prefill || ""} key={`pay-${extra || ideas.prefill || ""}`} />
            </label>
          )}
          <label><input type="checkbox" name="extraConfirmed" value="yes" required /> I confirm this extra transport charge</label>
        </>
      ) : null}
      <label className="field">Base rate (KES)<input name="baseRate" inputMode="decimal" required value={base} onChange={(event) => setBase(event.target.value)} /></label>
      {listed?.amount && listed.amount > 0 ? <p className="muted">{overridden ? `Overridden. Current rate is KSh ${listed.amount.toLocaleString("en-KE")}` : "Using the current rate"}</p> : null}
      <label>Fuel paid on behalf
        <select name="fuelPaid" value={fuel ? "yes" : "no"} onChange={(event) => setFuel(event.target.value === "yes")}>
          <option value="no">No</option>
          <option value="yes">Yes</option>
        </select>
      </label>
      {fuel ? (
        <>
          <label className="field">Litres<input name="fuelLitres" inputMode="decimal" required /></label>
          <label className="field">Price per litre<input name="fuelPrice" inputMode="decimal" required /></label>
          <label className="field">Receipt / pump slip no.<input name="fuelReceipt" required /></label>
        </>
      ) : null}
      <button className="btn" type="submit">Record trip</button>
    </form>
  );
}
