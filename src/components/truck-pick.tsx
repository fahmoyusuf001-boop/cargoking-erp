"use client";

import { useMemo, useState } from "react";
import { plateKey } from "@/lib/field-loading";

export function TruckPick({ index, trucks }: { index: number; trucks: { id: string; plate: string; label: string }[] }) {
  const [mode, setMode] = useState<"registered" | "other">("registered");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<{ id: string; plate: string } | null>(null);
  const matches = useMemo(() => {
    const key = plateKey(query);
    if (!key) return [];
    return trucks.filter((truck) => plateKey(truck.plate).includes(key) || truck.label.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8);
  }, [query, trucks]);

  return (
    <div>
      <input type="hidden" name={`truckMode_${index}`} value={mode} />
      <div className="row" role="group" aria-label="Truck source">
        <button className={mode === "registered" ? "btn tiny" : "btn secondary tiny"} type="button" onClick={() => setMode("registered")}>Registered truck</button>
        <button className={mode === "other" ? "btn tiny" : "btn secondary tiny"} type="button" onClick={() => setMode("other")}>Other truck</button>
      </div>
      {mode === "registered" ? (
        <>
          <input type="hidden" name={`truck_${index}`} value={picked?.plate || ""} />
          <input type="hidden" name={`truckId_${index}`} value={picked?.id || ""} />
          {picked ? (
            <p>Selected <b>{picked.plate}</b> <button className="btn secondary tiny" type="button" onClick={() => { setPicked(null); setQuery(""); }}>Change</button></p>
          ) : (
            <>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by plate" autoCapitalize="characters" aria-label="Search registered trucks by plate" />
              {query.trim() ? (
                matches.length ? (
                  <div className="row">
                    {matches.map((truck) => (
                      <button key={truck.id} className="btn secondary tiny" type="button" onClick={() => { setPicked({ id: truck.id, plate: truck.plate }); setQuery(truck.plate); }}>
                        {truck.plate}{truck.label ? ` · ${truck.label}` : ""}
                      </button>
                    ))}
                  </div>
                ) : <p className="muted">No registered truck matches. Use Other truck for a plate that is not on the fleet.</p>
              ) : <p className="muted">Pick a truck from the fleet. A typed plate that is not registered will not be saved.</p>}
            </>
          )}
        </>
      ) : (
        <>
          <label className="field">Truck plate / reg
            <input name={`truck_${index}`} placeholder="KXX 000A" autoCapitalize="characters" />
          </label>
          <label className="field">Truck owner
            <input name={`owner_${index}`} placeholder="Owner name / company" />
          </label>
        </>
      )}
    </div>
  );
}
