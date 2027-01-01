"use client";

import { useMemo, useState } from "react";
import { SpareDriverSearch } from "@/components/spare-driver-search";
import { SpareSignPad } from "@/components/spare-sign-pad";
import { SpareTruckSearch } from "@/components/spare-truck-search";
import { SpareTyreFields } from "@/components/spare-tyre-fields";
import { TRUCK_INSPECTION_ITEMS, inspectionTyrePosition } from "@/lib/truck-inspection";
import { TYRE_CONDITIONS } from "@/lib/tyres";
import { SubmitButton } from "@/components/submit-button";

type TruckOption = {
  id: string;
  registration: string;
  ownerName: string | null;
  lastDriverName?: string;
  lastDriverPhone?: string;
};
type DriverOption = { id: string; name: string; phone: string | null };
type FittedTyre = { position: string; serial: string; condition: string };

export function TruckInspectionForm({
  trucks,
  drivers,
  tyresByTruck = {},
}: {
  trucks: TruckOption[];
  drivers: DriverOption[];
  tyresByTruck?: Record<string, FittedTyre[]>;
}) {
  const [truckId, setTruckId] = useState("");
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  const [serialMatch, setSerialMatch] = useState<Record<string, boolean>>({});
  const selected = trucks.find((truck) => truck.id === truckId) || null;
  const fitted = tyresByTruck[truckId] || [];
  const driverChoices = useMemo(() => drivers, [drivers]);

  return (
    <form className="section spares-form inspection-form" action="/api/inspection" method="post" encType="multipart/form-data">
      <input type="hidden" name="action" value="save" />
      <SpareTruckSearch trucks={trucks} onPick={(truck) => setTruckId(truck?.id || "")} />
      {selected ? <p><a href={`/spares/tyres/${selected.id}`}>Tyres on {selected.registration}</a></p> : null}
      <SpareDriverSearch
        key={truckId || "driver"}
        drivers={driverChoices}
        initialName={selected?.lastDriverName || ""}
        initialPhone={selected?.lastDriverPhone || ""}
      />
      <label className="field">Odometer km
        <input name="odometerKm" inputMode="numeric" required />
      </label>
      <SpareTyreFields />
      {TRUCK_INSPECTION_ITEMS.map((item) => {
        const position = inspectionTyrePosition(item.key);
        const expected = position ? fitted.find((row) => row.position === position) : null;
        const mismatchForced = Boolean(expected && !serialMatch[item.key]);
        return (
          <fieldset key={item.key} className="inspection-item">
            <legend>{item.label}</legend>
            {expected ? (
              <div className="spare-tyre-expected">
                <p>Expected serial {expected.serial} · {expected.condition}</p>
                <label className="spare-pending-check">
                  <input
                    type="checkbox"
                    name={`serialMatch-${item.key}`}
                    value="1"
                    checked={Boolean(serialMatch[item.key])}
                    onChange={(event) => setSerialMatch((current) => ({ ...current, [item.key]: event.target.checked }))}
                  />
                  Serial matches
                </label>
                {!serialMatch[item.key] ? (
                  <>
                    <label className="field">Serial seen
                      <input name={`serialSeen-${item.key}`} required autoCapitalize="characters" />
                    </label>
                    <label className="field">Condition seen
                      <select name={`conditionSeen-${item.key}`} required defaultValue="">
                        <option value="">NEW or RE-TREAD</option>
                        {TYRE_CONDITIONS.map((condition) => <option key={condition} value={condition}>{condition}</option>)}
                      </select>
                    </label>
                    <p className="muted">If the serial does not match, or a NEW tyre is now RE-TREAD, this item is flagged DAMAGED and needs a photo.</p>
                  </>
                ) : null}
              </div>
            ) : position ? <p className="muted">No serial recorded for this position yet.</p> : null}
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
            {damaged[item.key] || mismatchForced ? (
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
        );
      })}
      <p>Driver signs</p>
      <SpareSignPad />
      <div className="spare-job-sticky">
        <SubmitButton className="btn spares-big">Save</SubmitButton>
      </div>
    </form>
  );
}
