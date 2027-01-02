"use client";

import { useEffect, useMemo, useState } from "react";
import { sparePlateQueryReady, spareTruckMatchesQuery } from "@/lib/spares";

export type SpareTruckChoice = { id: string; registration: string; ownerName?: string | null; servicePending?: boolean };

export function SpareTruckSearch({
  trucks,
  name = "truckId",
  allowOutside = false,
  allowEmpty = false,
  required = true,
  initial = null,
  emptyHint = "",
  onPick,
}: {
  trucks: SpareTruckChoice[];
  name?: string;
  allowOutside?: boolean;
  allowEmpty?: boolean;
  required?: boolean;
  initial?: SpareTruckChoice | null;
  emptyHint?: string;
  onPick?: (truck: SpareTruckChoice | null, typedPlate: string) => void;
}) {
  const [query, setQuery] = useState(initial?.registration || "");
  const [picked, setPicked] = useState<SpareTruckChoice | null>(initial);
  const [outsidePlate, setOutsidePlate] = useState("");
  const matches = useMemo(() => {
    if (!sparePlateQueryReady(query) || picked || outsidePlate) return [];
    return trucks.filter((truck) => spareTruckMatchesQuery(truck.registration, query)).slice(0, 8);
  }, [trucks, query, picked, outsidePlate]);
  const showOutside = allowOutside && sparePlateQueryReady(query) && !picked && !outsidePlate && matches.length === 0;

  useEffect(() => {
    setQuery(initial?.registration || "");
    setPicked(initial);
    setOutsidePlate("");
  }, [initial?.id]);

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
          required={required && !allowEmpty && !picked && !outsidePlate}
        />
      </label>
      {emptyHint && !picked ? <p className="muted">{emptyHint}</p> : null}
      {picked || outsidePlate ? (
        <p>
          {picked ? `${picked.registration} · ${picked.ownerName || "—"}` : `Outside truck: ${outsidePlate}`}
          {picked?.servicePending ? <> · <span className="spare-service-pending">Service pending</span></> : null}
          {" "}
          <button className="btn secondary tiny" type="button" onClick={clear}>Change</button>
        </p>
      ) : null}
      {matches.length ? (
        <div className="spare-truck-hits">
          {matches.map((truck) => (
            <button key={truck.id} className="spare-truck-hit" type="button" onClick={() => choose(truck)}>
              <b>{truck.registration}</b>
              <span>{truck.ownerName || "—"}{truck.servicePending ? " · Service pending" : ""}</span>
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
