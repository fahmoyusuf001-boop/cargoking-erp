"use client";

import { useState } from "react";
import { plateKey } from "@/lib/field-loading";

export function TruckPick({ index, trucks }: { index: number; trucks: { id: string; plate: string; label: string }[] }) {
  const [plate, setPlate] = useState("");
  const match = trucks.find((truck) => plateKey(truck.plate) === plateKey(plate));
  const listId = `field-trucks-${index}`;
  return (
    <>
      <input name={`truck_${index}`} list={listId} value={plate} onChange={(event) => setPlate(event.target.value)} placeholder="Search a fleet truck or type a plate" autoCapitalize="characters" />
      <datalist id={listId}>{trucks.map((truck) => <option key={truck.id} value={truck.plate}>{truck.label}</option>)}</datalist>
      <input type="hidden" name={`truckId_${index}`} value={match?.id || ""} />
      {plate.trim() && !match ? (
        <>
          <label className="field">Truck owner name
            <input name={`owner_${index}`} required placeholder="Required for a truck not on the fleet list" />
          </label>
          <label className="field">Owner phone
            <input name={`phone_${index}`} required placeholder="Required for a truck not on the fleet list" />
          </label>
        </>
      ) : null}
    </>
  );
}
