"use client";

import { useEffect, useState } from "react";
import { addDays } from "@/lib/dates";
import Link from "next/link";
import { CONTAINER_MISSING, TRUCK_MISSING, TRUCK_OPEN, cityKey, containerShapeOk, normaliseContainer, rateOverridden } from "@/lib/transport";
import { DRIVER_MILEAGE_AMOUNTS, DRIVER_MILEAGE_AMOUNT_REQUIRED, DRIVER_MILEAGE_LOCKED, truckMileageLocked } from "@/lib/driver-mileage";
import { reservedTruckIssue, trucksForReservedContainer } from "@/lib/own-fleet-loads";
import { SpecialCargoTag } from "@/components/special-cargo-tag";

type Truck = { id: string; plate: string; type: string; open: boolean; owner: string; company: string; ownerName?: string; ownerOther?: string; truckCompany?: string; transporterName?: string; ownerCompany?: string; driverName: string; driverPhone: string; driverIdNo: string; driverLicence: string };
type Box = { id: string; number: string; raw: string; size: string; blNumber: string; consignee: string; client: string; total: number; loaded: number; reservedByName?: string; specialTag?: string | null; destination?: string };
type LooseBl = { blNumber: string; consignee: string };

export function TripForm({ trucks, containers, looseBls, rates, canAddRate, mileageLocks = [], allowedTruckOwners = [], initialContainer = "", initialBl = "" }: { trucks: Truck[]; containers: Box[]; looseBls: LooseBl[]; rates: { name: string; amount: number | null }[]; canAddRate: boolean; mileageLocks?: { nameKey: string; label: string }[]; allowedTruckOwners?: string[]; initialContainer?: string; initialBl?: string }) {
  const [cargoType, setCargoType] = useState<"CONTAINERIZED" | "LOOSE">("CONTAINERIZED");
  const [plate, setPlate] = useState("");
  const [container, setContainer] = useState(initialContainer);
  const [blNumber, setBlNumber] = useState(initialBl);
  const [loadNote, setLoadNote] = useState("");
  const [destination, setDestination] = useState("");
  const [base, setBase] = useState("");
  const [loading, setLoading] = useState("");
  const [fieldWarn, setFieldWarn] = useState("");
  const [fuel, setFuel] = useState(false);
  const [fuelLitres, setFuelLitres] = useState("");
  const [fuelPrice, setFuelPrice] = useState("");
  const [fuelReceipt, setFuelReceipt] = useState("");
  const [pumpBanner, setPumpBanner] = useState("");
  const [pumpTruck, setPumpTruck] = useState("");
  const [mileage, setMileage] = useState(true);
  const [mileageAmount, setMileageAmount] = useState("");
  const [mileageError, setMileageError] = useState("");
  const loose = cargoType === "LOOSE";
  const box = containers.find((item) => item.number === normaliseContainer(container));
  const reserved = Boolean(box?.reservedByName);
  const visibleTrucks = trucksForReservedContainer(trucks, reserved, allowedTruckOwners);
  const truck = visibleTrucks.find((item) => item.plate.toUpperCase() === plate.replace(/\s+/g, "").toUpperCase())
    || (!reserved ? trucks.find((item) => item.plate.toUpperCase() === plate.replace(/\s+/g, "").toUpperCase()) : undefined);
  const mileageLocked = Boolean(truck && truckMileageLocked(truck, mileageLocks));
  const looseBl = looseBls.find((item) => item.blNumber.replace(/\s+/g, "").toUpperCase() === blNumber.replace(/\s+/g, "").toUpperCase());
  const blMatches = looseBls.filter((item) => !blNumber.trim() || item.blNumber.toLowerCase().includes(blNumber.trim().toLowerCase())).slice(0, 8);
  const containerError = !loose && container && (!containerShapeOk(container) || !box) ? CONTAINER_MISSING : "";
  const typedTruck = trucks.find((item) => item.plate.toUpperCase() === plate.replace(/\s+/g, "").toUpperCase());
  const reserveError = plate ? reservedTruckIssue({
    containerNumber: box?.raw || container,
    reservedByName: box?.reservedByName,
    ownerName: typedTruck?.ownerName,
    otherTruck: Boolean(!typedTruck),
    allowedOwners: allowedTruckOwners,
  }) : null;
  const truckError = plate && !typedTruck ? TRUCK_MISSING : typedTruck?.open ? TRUCK_OPEN : reserveError || "";
  const due = loading ? addDays(loading, 14) : "";
  useEffect(() => {
    if (loose || !container.trim() || !plate.trim() || !loading) {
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
  }, [container, plate, loading, loose]);
  useEffect(() => {
    const ready = loose ? Boolean(blNumber.trim() && plate.trim()) : Boolean(container.trim());
    if (!ready) {
      setPumpBanner("");
      setPumpTruck("");
      return;
    }
    const handle = setTimeout(() => {
      const params = loose
        ? new URLSearchParams({ cargo: "loose", bl: blNumber, truck: plate })
        : new URLSearchParams({ container });
      fetch(`/api/transport/pump-fuel?${params.toString()}`)
        .then((response) => response.json())
        .then((body: { banner?: string; summary?: { litres: number; pricePerLitre: number; trucks: string[] } | null }) => {
          if (!body.summary) {
            setPumpBanner("");
            setPumpTruck("");
            return;
          }
          setPumpBanner(body.banner || "");
          setFuel(true);
          setFuelLitres(String(body.summary.litres));
          setFuelPrice(String(body.summary.pricePerLitre));
          setFuelReceipt((current) => current || "PUMP");
          setPumpTruck(body.summary.trucks[0] || "");
        })
        .catch(() => setPumpBanner(""));
    }, 300);
    return () => clearTimeout(handle);
  }, [container, blNumber, plate, loose]);
  useEffect(() => {
    if (pumpTruck && !plate.trim()) setPlate(pumpTruck);
  }, [pumpTruck, plate]);
  const listed = rates.find((rate) => cityKey(rate.name) === cityKey(destination));
  const overridden = base !== "" && rateOverridden(listed?.amount, Number(base));
  useEffect(() => {
    if (mileageLocked) {
      setMileage(true);
      setMileageError("");
    }
  }, [mileageLocked, truck?.id]);
  return (
    <form
      className="form-grid"
      action="/api/transport/trip"
      method="post"
      onSubmit={(event) => {
        if ((mileageLocked || mileage) && !mileageAmount) {
          event.preventDefault();
          setMileageError(mileageLocked ? DRIVER_MILEAGE_LOCKED : DRIVER_MILEAGE_AMOUNT_REQUIRED);
        }
        if (reserveError) event.preventDefault();
      }}
    >
      <fieldset className="field" style={{ gridColumn: "1 / -1" }}>
        <legend>Cargo Type</legend>
        <label><input type="radio" name="cargoType" value="CONTAINERIZED" checked={!loose} onChange={() => { setCargoType("CONTAINERIZED"); setPumpBanner(""); }} /> Containerized</label>
        {" "}
        <label><input type="radio" name="cargoType" value="LOOSE" checked={loose} onChange={() => { setCargoType("LOOSE"); setContainer(""); setPumpBanner(""); }} /> Loose Cargo</label>
      </fieldset>
      <label className="field">Loading date
        <input type="date" name="loadingDate" required value={loading} onChange={(event) => setLoading(event.target.value)} />
      </label>
      <p className="muted">Payment due {due || "—"} (loading date + 14 days)</p>
      {loose ? (
        <>
          <label className="field">BL Number
            <input name="blNumber" required list="loose-bls" value={blNumber} onChange={(event) => setBlNumber(event.target.value)} autoCapitalize="characters" placeholder="Type Loose Cargo BL" />
          </label>
          <datalist id="loose-bls">{blMatches.map((item) => <option key={item.blNumber} value={item.blNumber}>{item.consignee}</option>)}</datalist>
          {looseBl ? <p>BL {looseBl.blNumber} · {looseBl.consignee}</p> : blNumber.trim() ? <p className="muted">Manual BL entry. The BL must already be recorded in Updates as Loose Cargo.</p> : null}
          <label className="field">Cargo / Load Description
            <input name="loadNote" value={loadNote} maxLength={80} onChange={(event) => setLoadNote(event.target.value)} placeholder="Wideload, HRC coils, 28 tons" />
          </label>
        </>
      ) : (
        <>
          <label className="field">Container no.
            <input name="container" required value={container} onChange={(event) => setContainer(event.target.value)} autoCapitalize="characters" />
          </label>
          {containerError ? <p className="field-error" role="alert">{containerError}</p> : null}
          {box ? <p>BL {box.blNumber} · {box.size} · {box.consignee} · {box.loaded} of {box.total} loaded</p> : initialBl ? <p>BL {initialBl}</p> : null}
          {box?.reservedByName ? <p className="muted">Reserved for CK trucks by {box.reservedByName}</p> : null}
          {box?.specialTag ? <p><SpecialCargoTag label={box.specialTag} />{box.destination ? ` · rate card for ${box.destination}` : ""}</p> : null}
          <input type="hidden" name="blLock" value={box ? `${box.blNumber}|${box.size}|${box.consignee}` : ""} />
        </>
      )}
      {pumpBanner ? <p className="flash bad" role="alert">{pumpBanner}</p> : null}
      <label className="field">Truck
        <input name="truck" required list="trucks" value={plate} onChange={(event) => setPlate(event.target.value)} />
      </label>
      <datalist id="trucks">{visibleTrucks.map((item) => <option key={item.id} value={item.plate}>{item.type} · {item.owner}</option>)}</datalist>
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
          const rate = rates.find((item) => cityKey(item.name) === cityKey(value));
          if (rate?.amount && rate.amount > 0) setBase(String(rate.amount));
        }} />
      </label>
      <datalist id="destinations">{rates.map((item) => <option key={item.name} value={item.name} />)}</datalist>
      {canAddRate ? <p><Link href="/transport/rates">Add a destination</Link></p> : null}
      <label className="field">Base rate (KES)<input name="baseRate" inputMode="decimal" required value={base} onChange={(event) => setBase(event.target.value)} /></label>
      {listed?.amount && listed.amount > 0 ? <p className="muted">{overridden ? `Overridden. Current rate is KSh ${listed.amount.toLocaleString("en-KE")}` : "Using the current rate"}</p> : null}
      <label className="field">Fuel paid on behalf
        <select name="fuelPaid" value={fuel ? "yes" : "no"} onChange={(event) => setFuel(event.target.value === "yes")} disabled={Boolean(pumpBanner)}>
          <option value="no">No</option>
          <option value="yes">Yes</option>
        </select>
      </label>
      {pumpBanner ? <input type="hidden" name="fuelPaid" value="yes" /> : null}
      {fuel ? (
        <>
          <label className="field">Litres<input name="fuelLitres" inputMode="decimal" required value={fuelLitres} onChange={(event) => setFuelLitres(event.target.value)} /></label>
          <label className="field">Price per litre<input name="fuelPrice" inputMode="decimal" required value={fuelPrice} onChange={(event) => setFuelPrice(event.target.value)} /></label>
          <label className="field">Receipt / pump slip no.<input name="fuelReceipt" required value={fuelReceipt} onChange={(event) => setFuelReceipt(event.target.value)} /></label>
        </>
      ) : null}
      <label className="field">Driver Mileage
        <select
          name="driverMileage"
          value={mileageLocked || mileage ? "yes" : "no"}
          disabled={mileageLocked}
          onChange={(event) => {
            const yes = event.target.value === "yes";
            setMileage(yes);
            if (!yes) setMileageAmount("");
            setMileageError("");
          }}
        >
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
      {mileageLocked ? <input type="hidden" name="driverMileage" value="yes" /> : null}
      {mileageLocked ? <p className="warn" role="status" style={{ gridColumn: "1 / -1" }}>Driver Mileage is locked to Yes for {truck?.owner || "this owner"}. Staff cannot choose No. Pick an amount.</p> : null}
      {mileageLocked || mileage ? (
        <label className="field">Driver Mileage amount (KES)
          <select name="driverMileageAmount" value={mileageAmount} onChange={(event) => { setMileageAmount(event.target.value); setMileageError(""); }}>
            <option value="">Choose amount</option>
            {DRIVER_MILEAGE_AMOUNTS.map((amount) => <option key={amount} value={String(amount)}>{amount.toLocaleString("en-KE")}</option>)}
          </select>
        </label>
      ) : <input type="hidden" name="driverMileageAmount" value="" />}
      {mileageError ? <p className="field-error" role="alert">{mileageError}</p> : null}
      <button className="btn" type="submit">Record trip</button>
    </form>
  );
}
