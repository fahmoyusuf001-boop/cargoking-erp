"use client";

import { useMemo, useState } from "react";

type TruckOption = { id: string; registration: string; ownerName: string; trailerNo: string };
type DriverOption = { id: string; name: string; phone: string | null };
type PersonOption = { kind: string; name: string; phone: string };

export function SpareJobOpenForm({
  trucks,
  drivers,
  people,
}: {
  trucks: TruckOption[];
  drivers: DriverOption[];
  people: PersonOption[];
}) {
  const [truckId, setTruckId] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const selected = trucks.find((truck) => truck.id === truckId) || null;
  const remembered = useMemo(() => people.filter((row) => row.kind === "DRIVER"), [people]);

  return (
    <form className="section spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
      <input type="hidden" name="action" value="open" />
      <input type="hidden" name="back" value="/spares/jobs" />
      <p className="spare-job-next">Next: Driver signs</p>
      <p className="muted">Who acts now: Job card clerk</p>
      <label className="field">CK / NEXUS truck
        <select name="truckId" required value={truckId} onChange={(event) => setTruckId(event.target.value)}>
          <option value="">Choose truck</option>
          {trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}</option>)}
        </select>
      </label>
      {selected ? <p>Owner / company: {selected.ownerName}</p> : null}
      <label className="field">Trailer no.
        <input name="trailerNo" defaultValue={selected?.trailerNo || ""} key={selected?.id || "none"} />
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
        <input name="odometerKm" inputMode="numeric" required />
      </label>
      <label className="field">Driver complaint
        <textarea name="complaint" required rows={3} />
      </label>
      <label className="field">Before photos
        <input name="photos" type="file" accept="image/*" capture="environment" multiple required />
      </label>
      <button className="btn spares-big" type="submit">Open job card</button>
    </form>
  );
}
