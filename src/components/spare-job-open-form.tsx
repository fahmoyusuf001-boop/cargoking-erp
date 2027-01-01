"use client";

import { useEffect, useMemo, useState } from "react";

const DRAFT_KEY = "spare-job-open";

type TruckOption = { id: string; registration: string; ownerName: string; trailerNo: string };
type DriverOption = { id: string; name: string; phone: string | null };
type PersonOption = { kind: string; name: string; phone: string };
type OpenCard = { id: string; number: string; truckId: string; plate: string };

export function SpareJobOpenForm({
  trucks,
  drivers,
  people,
  openCards,
  initialTruckId = "",
}: {
  trucks: TruckOption[];
  drivers: DriverOption[];
  people: PersonOption[];
  openCards: OpenCard[];
  initialTruckId?: string;
}) {
  const [truckId, setTruckId] = useState(initialTruckId);
  const [trailerNo, setTrailerNo] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [odometerKm, setOdometerKm] = useState("");
  const [complaint, setComplaint] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const selected = trucks.find((truck) => truck.id === truckId) || null;
  const existing = openCards.find((card) => card.truckId === truckId) || null;
  const remembered = useMemo(() => people.filter((row) => row.kind === "DRIVER"), [people]);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null") as null | {
        truckId?: string; trailerNo?: string; driverName?: string; driverPhone?: string; odometerKm?: string; complaint?: string;
      };
      if (!saved) {
        setDraftReady(true);
        return;
      }
      if (saved.truckId && !initialTruckId) setTruckId(saved.truckId);
      if (saved.trailerNo) setTrailerNo(saved.trailerNo);
      if (saved.driverName) setDriverName(saved.driverName);
      if (saved.driverPhone) setDriverPhone(saved.driverPhone);
      if (saved.odometerKm) setOdometerKm(saved.odometerKm);
      if (saved.complaint) setComplaint(saved.complaint);
    } catch {
      sessionStorage.removeItem(DRAFT_KEY);
    }
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ truckId, trailerNo, driverName, driverPhone, odometerKm, complaint }));
  }, [draftReady, truckId, trailerNo, driverName, driverPhone, odometerKm, complaint]);

  return (
    <form className="section spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
      <input type="hidden" name="action" value="open" />
      <input type="hidden" name="back" value="/spares/jobs/new" />
      <p className="spare-job-next">Next: Driver signs</p>
      <p className="muted">Who acts now: Job card clerk</p>
      <label className="field">CK / NEXUS truck
        <select name="truckId" required value={truckId} onChange={(event) => {
          const next = event.target.value;
          setTruckId(next);
          const truck = trucks.find((row) => row.id === next);
          if (truck?.trailerNo) setTrailerNo(truck.trailerNo);
        }}>
          <option value="">Choose truck</option>
          {trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}</option>)}
        </select>
      </label>
      {selected ? <p>Owner / company: {selected.ownerName}</p> : null}
      {existing ? (
        <p className="flash bad">
          {existing.plate} already has an open job card.{" "}
          <a href={`/spares/jobs/${existing.id}`}>Open {existing.number}</a>
        </p>
      ) : null}
      <label className="field">Trailer no.
        <input name="trailerNo" value={trailerNo} onChange={(event) => setTrailerNo(event.target.value)} />
      </label>
      <label className="field">Driver
        <select
          defaultValue=""
          onChange={(event) => {
            const driver = drivers.find((row) => row.id === event.target.value);
            const rememberedDriver = remembered.find((row) => `${row.name}|${row.phone}` === event.target.value);
            if (driver) {
              setDriverName(driver.name);
              setDriverPhone(driver.phone || "");
            } else if (rememberedDriver) {
              setDriverName(rememberedDriver.name);
              setDriverPhone(rememberedDriver.phone);
            }
          }}
        >
          <option value="">Pick a saved driver, or type below</option>
          {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}{driver.phone ? ` · ${driver.phone}` : ""}</option>)}
          {remembered.map((row) => <option key={`${row.name}-${row.phone}`} value={`${row.name}|${row.phone}`}>{row.name} · {row.phone}</option>)}
        </select>
      </label>
      <label className="field">Driver name
        <input name="driverName" required value={driverName} onChange={(event) => setDriverName(event.target.value)} />
      </label>
      <label className="field">Driver phone
        <input name="driverPhone" required value={driverPhone} onChange={(event) => setDriverPhone(event.target.value)} />
      </label>
      <label className="field">Odometer km
        <input name="odometerKm" inputMode="numeric" required value={odometerKm} onChange={(event) => setOdometerKm(event.target.value)} />
      </label>
      <label className="field">Driver complaint
        <textarea name="complaint" required rows={3} value={complaint} onChange={(event) => setComplaint(event.target.value)} />
      </label>
      <label className="field">Before photos
        <input className="spare-job-camera" name="photos" type="file" accept="image/*" capture="environment" multiple required />
      </label>
      <div className="spare-job-sticky">
        <button className="btn spares-big" type="submit" disabled={Boolean(existing)}>Next</button>
      </div>
    </form>
  );
}
