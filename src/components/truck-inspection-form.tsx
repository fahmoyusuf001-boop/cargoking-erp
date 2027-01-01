"use client";

import { useMemo, useState } from "react";
import { SpareDriverSearch } from "@/components/spare-driver-search";
import { SpareSignPad } from "@/components/spare-sign-pad";
import { SpareTruckSearch } from "@/components/spare-truck-search";
import { TRUCK_INSPECTION_ITEMS } from "@/lib/truck-inspection";
import { SubmitButton } from "@/components/submit-button";

type TruckOption = {
  id: string;
  registration: string;
  ownerName: string | null;
  lastDriverName?: string;
  lastDriverPhone?: string;
};
type DriverOption = { id: string; name: string; phone: string | null };

export function TruckInspectionForm({
  trucks,
  drivers,
}: {
  trucks: TruckOption[];
  drivers: DriverOption[];
}) {
  const [truckId, setTruckId] = useState("");
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  const selected = trucks.find((truck) => truck.id === truckId) || null;
  const driverChoices = useMemo(() => drivers, [drivers]);

  return (
    <form className="section spares-form inspection-form" action="/api/inspection" method="post" encType="multipart/form-data">
      <input type="hidden" name="action" value="save" />
      <SpareTruckSearch trucks={trucks} onPick={(truck) => setTruckId(truck?.id || "")} />
      {selected ? <p><a href={`/tyres/${selected.id}`}>Tyres on {selected.registration}</a></p> : null}
      <SpareDriverSearch
        key={truckId || "driver"}
        drivers={driverChoices}
        initialName={selected?.lastDriverName || ""}
        initialPhone={selected?.lastDriverPhone || ""}
      />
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
        <SubmitButton className="btn spares-big">Save</SubmitButton>
      </div>
    </form>
  );
}
