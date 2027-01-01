"use client";

import { useState } from "react";
import { SpareSignPad } from "@/components/spare-sign-pad";
import { TRUCK_INSPECTION_ITEMS } from "@/lib/truck-inspection";

type TruckOption = { id: string; registration: string; ownerName: string | null };
type DriverOption = { id: string; name: string; phone: string | null };

export function TruckInspectionForm({ trucks, drivers }: { trucks: TruckOption[]; drivers: DriverOption[] }) {
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});

  return (
    <form className="section spares-form inspection-form" action="/api/inspection" method="post" encType="multipart/form-data">
      <input type="hidden" name="action" value="save" />
      <label className="field">Truck
        <select name="truckId" required defaultValue="">
          <option value="">Choose truck</option>
          {trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}{truck.ownerName ? ` · ${truck.ownerName}` : ""}</option>)}
        </select>
      </label>
      <label className="field">Driver
        <select
          defaultValue=""
          onChange={(event) => {
            const driver = drivers.find((row) => row.id === event.target.value);
            if (!driver) return;
            setDriverName(driver.name);
            setDriverPhone(driver.phone || "");
          }}
        >
          <option value="">Pick a saved driver, or type below</option>
          {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
        </select>
      </label>
      <label className="field">Driver name
        <input name="driverName" required value={driverName} onChange={(event) => setDriverName(event.target.value)} />
      </label>
      <label className="field">Driver phone
        <input name="driverPhone" value={driverPhone} onChange={(event) => setDriverPhone(event.target.value)} />
      </label>
      <label className="field">Odometer km
        <input name="odometerKm" inputMode="numeric" required />
      </label>
      {TRUCK_INSPECTION_ITEMS.map((item) => (
        <fieldset key={item.key} className="inspection-item">
          <legend>{item.label}</legend>
          <div className="inspection-status">
            {(["GOOD", "FAIR", "DAMAGED"] as const).map((status) => (
              <label key={status}>
                <input
                  type="radio"
                  name={`status-${item.key}`}
                  value={status}
                  required
                  onChange={() => setDamaged((current) => ({ ...current, [item.key]: status === "DAMAGED" }))}
                />
                {status}
              </label>
            ))}
          </div>
          {damaged[item.key] ? (
            <>
              <label className="field">Damage photo
                <input className="spare-job-camera" name={`photo-${item.key}`} type="file" accept="image/*" capture="environment" required />
              </label>
              <label className="field">Note
                <input name={`note-${item.key}`} />
              </label>
            </>
          ) : null}
        </fieldset>
      ))}
      <p>Driver signs</p>
      <SpareSignPad />
      <div className="spare-job-sticky">
        <button className="btn spares-big" type="submit">Save</button>
      </div>
    </form>
  );
}
