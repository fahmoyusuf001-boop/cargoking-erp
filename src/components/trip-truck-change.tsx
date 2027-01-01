"use client";

import { useMemo, useState } from "react";
import { TWO_NAMES_MESSAGE, twoNameIssue } from "@/lib/truck-registry";
import { DRIVER_MILEAGE_AMOUNTS, truckMileageLocked } from "@/lib/driver-mileage";
import { SimilarNameNotice, similarNameBlocksSave } from "@/components/similar-name-notice";
import { reservedTruckIssue, trucksForReservedContainer } from "@/lib/own-fleet-loads";

type Preview = {
  tripId: string;
  container: string;
  blNumber: string;
  paid: boolean;
  pending: boolean;
  current: { truckId: string | null; plate: string; owner: string; driverId: string | null; driverName: string };
  fieldLoading: { plate: string; owner: string } | null;
  fieldMismatch: boolean;
  fuel: { linked: boolean; fuelTotal: number; fuelPending: boolean; records: { id: string; truckNumber: string; truckOwner: string; litres: number }[] };
  trucks: { id: string; plate: string; owner: string; ownerName?: string; driverId: string | null; driverName: string; open: boolean; mileageLocked?: boolean }[];
  drivers: { id: string; name: string }[];
  driverMileage?: boolean;
  driverMileageAmount?: number;
  reservedByName?: string;
  allowedTruckOwners?: string[];
};

export function TripTruckChangeButton({
  tripId,
  back,
  mode,
  pending,
  paid,
}: {
  tripId: string;
  back: string;
  mode: "change" | "request";
  pending?: boolean;
  paid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [truckId, setTruckId] = useState("");
  const [registerNew, setRegisterNew] = useState(false);
  const [plate, setPlate] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [truckCompany, setTruckCompany] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [driverMode, setDriverMode] = useState("new-truck");
  const [driverId, setDriverId] = useState("");
  const [reason, setReason] = useState("");
  const [confirmFuel, setConfirmFuel] = useState(false);
  const [updateFuel, setUpdateFuel] = useState(false);
  const [confirmOpenTrip, setConfirmOpenTrip] = useState(false);
  const [existingNames, setExistingNames] = useState<string[]>([]);
  const [canConfirmSimilar, setCanConfirmSimilar] = useState(false);
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const [mileageAmount, setMileageAmount] = useState("");

  const selected = preview?.trucks.find((truck) => truck.id === truckId) || null;
  const proposedLocked = registerNew
    ? truckMileageLocked({ ownerName, truckCompany: truckCompany || ownerName, transporterName: ownerName, ownerOther: truckCompany || ownerName }, ["cargoking", "nexus", "anzal", "anzal cking", "maryam", "maryam cking", "meryam", "meryam cking", "suleiman abdi", "adan reys", "yusuf abdullahi nexus", "yusuf nexus", "cargoking express ltd"])
    : Boolean(selected?.mileageLocked);
  const needsMileage = Boolean(proposedLocked && !preview?.driverMileage);
  const reserved = Boolean(preview?.reservedByName);
  const visibleTrucks = trucksForReservedContainer(preview?.trucks || [], reserved, preview?.allowedTruckOwners || []);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!preview) return [];
    if (!needle) return visibleTrucks.slice(0, 8);
    return visibleTrucks.filter((truck) => truck.plate.toLowerCase().includes(needle) || truck.owner.toLowerCase().includes(needle)).slice(0, 8);
  }, [preview, query, visibleTrucks]);
  const reserveError = reservedTruckIssue({
    containerNumber: preview?.container,
    reservedByName: preview?.reservedByName,
    ownerName: selected?.ownerName,
    otherTruck: Boolean(registerNew || (truckId && !selected)),
    allowedOwners: preview?.allowedTruckOwners,
  });

  async function openModal() {
    setError("");
    setOpen(true);
    try {
      const response = await fetch(`/api/transport/truck-change?tripId=${encodeURIComponent(tripId)}`);
      const body = await response.json() as Preview & { error?: string };
      if (!response.ok) {
        setError(body.error || "Could not load this trip");
        return;
      }
      setPreview(body);
      const namesResponse = await fetch("/api/transport/owner-names");
      const namesBody = await namesResponse.json() as { names?: string[]; canConfirmSimilar?: boolean };
      setExistingNames(namesBody.names || []);
      setCanConfirmSimilar(Boolean(namesBody.canConfirmSimilar));
    } catch {
      setError("Could not load this trip");
    }
  }

  if (paid || pending) return null;

  const ownerIssue = registerNew ? twoNameIssue(ownerName, { required: true, allowBuiltIn: true }) : null;
  const targetOpen = Boolean(selected?.open);
  const fuelLinked = Boolean(preview?.fuel.linked);
  const canSubmit = Boolean(reason.trim())
    && (registerNew ? Boolean(plate.trim() && ownerName.trim() && ownerPhone.trim() && !ownerIssue) : Boolean(truckId))
    && (!fuelLinked || mode === "request" || confirmFuel)
    && (!targetOpen || mode === "request" || confirmOpenTrip)
    && (!needsMileage || mode === "request" || Boolean(mileageAmount));

  return (
    <>
      <button className="btn secondary tiny" type="button" onClick={openModal}>
        {mode === "change" ? "Change Truck" : "Request truck change"}
      </button>
      {open ? (
        <div className="modal-back" role="presentation">
          <form
            className="modal wide"
            action="/api/transport/truck-change"
            method="post"
            onSubmit={(event) => {
              if (registerNew && similarNameBlocksSave(ownerName, existingNames, canConfirmSimilar, confirmSimilar)) event.preventDefault();
              if (reserveError) event.preventDefault();
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`truck-change-${tripId}`}
          >
            <input type="hidden" name="action" value={mode === "request" ? "request" : "change"} />
            <input type="hidden" name="tripId" value={tripId} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="truckId" value={registerNew ? "" : truckId} />
            <p className="label" id={`truck-change-${tripId}`}>{mode === "change" ? "Change Truck" : "Request truck change"}</p>
            {error ? <p className="flash bad" role="alert">{error}</p> : null}
            {preview ? (
              <>
                <p><b>{preview.container}</b> · {preview.blNumber}</p>
                {preview.reservedByName ? <p className="muted">Reserved for CK trucks by {preview.reservedByName}</p> : null}
                {reserveError ? <p className="flash bad" role="alert">{reserveError}</p> : null}
                <div className="compare-grid">
                  <div>
                    <p className="label">Current truck</p>
                    <p><b>{preview.current.plate || "—"}</b></p>
                    <p>{preview.current.owner || "No owner recorded"}</p>
                    <p className="muted">Driver: {preview.current.driverName || "—"}</p>
                  </div>
                  <div>
                    <p className="label">Field Loading</p>
                    {preview.fieldLoading ? (
                      <>
                        <p><b>{preview.fieldLoading.plate || "—"}</b></p>
                        <p>{preview.fieldLoading.owner || "No owner recorded"}</p>
                        {preview.fieldMismatch ? <p className="flash bad">Field Loading truck does not match this trip.</p> : <p className="muted">Matches the trip truck.</p>}
                      </>
                    ) : <p className="muted">No Field Loading record for this container.</p>}
                  </div>
                </div>
                {preview.paid ? <p className="flash bad">A paid trip cannot be reassigned.</p> : null}
                {preview.pending ? <p className="warn">A truck change is already waiting for Admin on this trip.</p> : null}
                {fuelLinked ? (
                  <div className="warn">
                    <p>Fuel is linked to this trip{preview.fuel.fuelTotal > 0 ? ` (KSh ${preview.fuel.fuelTotal.toLocaleString("en-KE")})` : ""}{preview.fuel.fuelPending ? " · waiting for a manager" : ""}{preview.fuel.records.length ? ` · ${preview.fuel.records.length} fuel record${preview.fuel.records.length === 1 ? "" : "s"}` : ""}.</p>
                    {mode === "change" ? (
                      <>
                        <label><input type="checkbox" name="confirmFuel" value="yes" checked={confirmFuel} onChange={(event) => setConfirmFuel(event.target.checked)} /> I confirm this unpaid trip has linked fuel and the truck can still be changed.</label>
                        <label><input type="checkbox" name="updateFuel" value="yes" checked={updateFuel} onChange={(event) => setUpdateFuel(event.target.checked)} /> Also update linked fuel records to the new truck and owner.</label>
                      </>
                    ) : (
                      <label><input type="checkbox" name="updateFuel" value="yes" checked={updateFuel} onChange={(event) => setUpdateFuel(event.target.checked)} /> Ask Admin to also update linked fuel records if this request is approved.</label>
                    )}
                  </div>
                ) : null}
                {reserved ? null : (
                <div className="row" role="group" aria-label="Truck source">
                  <button className={!registerNew ? "btn tiny" : "btn secondary tiny"} type="button" onClick={() => setRegisterNew(false)}>Registered truck</button>
                  <button className={registerNew ? "btn tiny" : "btn secondary tiny"} type="button" onClick={() => { setRegisterNew(true); setTruckId(""); }}>Register new truck</button>
                </div>
                )}
                {!registerNew ? (
                  <>
                    <label className="field">Search plate or owner
                      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="KDA 123A or owner name" />
                    </label>
                    <div className="row">
                      {matches.map((truck) => (
                        <button key={truck.id} className={truck.id === truckId ? "btn tiny" : "btn secondary tiny"} type="button" onClick={() => setTruckId(truck.id)}>
                          {truck.plate} · {truck.owner}{truck.open ? " · open trip" : ""}
                        </button>
                      ))}
                    </div>
                    {selected ? <p>Selected <b>{selected.plate}</b> · {selected.owner}{selected.driverName ? ` · driver ${selected.driverName}` : ""}</p> : <p className="muted">Pick the truck this unpaid trip should move to.</p>}
                    {targetOpen ? (
                      <div className="warn">
                        <p>{selected?.plate} already has an open trip.</p>
                        {mode === "change" ? <label><input type="checkbox" name="confirmOpenTrip" value="yes" checked={confirmOpenTrip} onChange={(event) => setConfirmOpenTrip(event.target.checked)} /> I confirm this truck already has an open trip.</label> : null}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <label className="field">New truck plate<input name="plate" value={plate} onChange={(event) => setPlate(event.target.value)} autoCapitalize="characters" required /></label>
                    <label className="field">Truck owner / company<input name="ownerName" value={ownerName} onChange={(event) => setOwnerName(event.target.value.toUpperCase())} autoCapitalize="characters" required /></label>
                    <SimilarNameNotice value={ownerName} existingNames={existingNames} canConfirm={canConfirmSimilar} confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setOwnerName} />
                    {ownerIssue ? <p className="flash bad" role="alert">{ownerIssue || TWO_NAMES_MESSAGE}</p> : null}
                    <label className="field">Truck company<input name="truckCompany" value={truckCompany} onChange={(event) => setTruckCompany(event.target.value.toUpperCase())} autoCapitalize="characters" placeholder="Same as owner if blank" /></label>
                    <label className="field">Owner phone<input name="ownerPhone" value={ownerPhone} onChange={(event) => setOwnerPhone(event.target.value)} required /></label>
                  </>
                )}
                {mode === "change" ? (
                  <>
                    <fieldset className="choice">
                      <legend>Driver on this trip</legend>
                      <label><input type="radio" name="driverMode" value="new-truck" checked={driverMode === "new-truck"} onChange={() => setDriverMode("new-truck")} /> Use the new truck&apos;s driver</label>
                      <label><input type="radio" name="driverMode" value="clear" checked={driverMode === "clear"} onChange={() => setDriverMode("clear")} /> Clear the driver</label>
                      <label><input type="radio" name="driverMode" value="keep" checked={driverMode === "keep"} onChange={() => setDriverMode("keep")} /> Keep the current trip driver</label>
                      <label><input type="radio" name="driverMode" value="pick" checked={driverMode === "pick"} onChange={() => setDriverMode("pick")} /> Choose a driver</label>
                    </fieldset>
                    {driverMode === "pick" ? (
                      <label className="field">Driver
                        <select name="driverId" value={driverId} onChange={(event) => setDriverId(event.target.value)} required>
                          <option value="">Choose driver</option>
                          {preview.drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
                        </select>
                      </label>
                    ) : null}
                  </>
                ) : <input type="hidden" name="driverMode" value="new-truck" />}
                {needsMileage ? (
                  <div className="warn">
                    <p>The new truck belongs to an owner whose Driver Mileage is locked to Yes. This trip currently has Driver Mileage No, so pick an amount before the truck is changed.</p>
                    {mode === "change" ? (
                      <label className="field">Driver Mileage amount (KES)
                        <select name="driverMileageAmount" value={mileageAmount} onChange={(event) => setMileageAmount(event.target.value)}>
                          <option value="">Choose amount</option>
                          {DRIVER_MILEAGE_AMOUNTS.map((amount) => <option key={amount} value={String(amount)}>{amount.toLocaleString("en-KE")}</option>)}
                        </select>
                      </label>
                    ) : <p className="muted">Admin will pick the amount when approving this request.</p>}
                  </div>
                ) : null}
                <label className="field">Reason
                  <textarea name="reason" required value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Why this unpaid trip is on the wrong truck" />
                </label>
              </>
            ) : <p className="muted">Loading trip details…</p>}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn" type="submit" disabled={!preview || preview.paid || preview.pending || !canSubmit}>
                {mode === "change" ? "Change truck" : "Send request"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
