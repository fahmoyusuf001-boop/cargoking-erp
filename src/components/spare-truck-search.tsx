"use client";

import { useMemo, useState } from "react";
import { sparePlateQueryReady, spareTruckMatchesQuery } from "@/lib/spares";

export type SpareTruckChoice = { id: string; registration: string; ownerName?: string | null };

export function SpareTruckSearch({
  trucks,
  name = "truckId",
  allowOutside = false,
  required = true,
  onPick,
}: {
  trucks: SpareTruckChoice[];
  name?: string;
  allowOutside?: boolean;
  required?: boolean;
  onPick?: (truck: SpareTruckChoice | null, typedPlate: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<SpareTruckChoice | null>(null);
  const [outsidePlate, setOutsidePlate] = useState("");
  const matches = useMemo(() => {
    if (!sparePlateQueryReady(query) || picked || outsidePlate) return [];
    return trucks.filter((truck) => spareTruckMatchesQuery(truck.registration, query)).slice(0, 8);
  }, [trucks, query, picked, outsidePlate]);
  const showOutside = allowOutside && sparePlateQueryReady(query) && !picked && !outsidePlate && matches.length === 0;

  function choose(truck: SpareTruckChoice) {
    setPicked(truck);
    setOutsidePlate("");
    setQuery(truck.registration);
    onPick?.(truck, "");
  }

  function chooseOutside() {
    const plate = query.trim().toUpperCase();
    setPicked(null);
    setOutsidePlate(plate);
    onPick?.(null, plate);
  }

  function clear() {
    setPicked(null);
    setOutsidePlate("");
    setQuery("");
    onPick?.(null, "");
  }

  return (
    <div className="spare-truck-search">
      <input type="hidden" name={name} value={picked?.id || ""} />
      {outsidePlate ? <input type="hidden" name="plate" value={outsidePlate} /> : null}
      <label className="field">Truck
        <input
          className="input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (picked || outsidePlate) {
              setPicked(null);
              setOutsidePlate("");
              onPick?.(null, "");
            }
          }}
          placeholder="Type part of the plate"
          autoComplete="off"
          required={required && !picked && !outsidePlate}
        />
      </label>
      {picked || outsidePlate ? (
        <p>
          {picked ? `${picked.registration} · ${picked.ownerName || "—"}` : `Outside truck: ${outsidePlate}`}
          {" "}
          <button className="btn secondary tiny" type="button" onClick={clear}>Change</button>
        </p>
      ) : null}
      {matches.length ? (
        <div className="spare-truck-hits">
          {matches.map((truck) => (
            <button key={truck.id} className="spare-truck-hit" type="button" onClick={() => choose(truck)}>
              <b>{truck.registration}</b>
              <span>{truck.ownerName || "—"}</span>
            </button>
          ))}
        </div>
      ) : null}
      {showOutside ? (
        <button className="spare-truck-hit" type="button" onClick={chooseOutside}>
          Outside truck: use '{query.trim().toUpperCase()}' as the plate
        </button>
      ) : null}
    </div>
  );
}
