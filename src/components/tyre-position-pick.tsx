"use client";

import { useState } from "react";
import { TYRE_POSITIONS } from "@/lib/tyres";

export function TyrePositionPick() {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  const matches = TYRE_POSITIONS.filter((row) => !picked && query.trim().length >= 1 && `${row.label} ${row.short}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8);
  return (
    <div>
      <label className="field">Position
        <input value={picked ? TYRE_POSITIONS.find((row) => row.key === picked)?.label || picked : query} onChange={(event) => { setPicked(""); setQuery(event.target.value); }} placeholder="Steer, drive, trailer, or spare" />
      </label>
      <input type="hidden" name="position" value={picked} />
      {matches.map((row) => (
        <button key={row.key} className="btn secondary" type="button" onClick={() => { setPicked(row.key); setQuery(row.label); }}>{row.label}</button>
      ))}
    </div>
  );
}
