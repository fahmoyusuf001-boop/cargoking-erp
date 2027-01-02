"use client";

import { useMemo, useState } from "react";

export function TyreSerialPick({ serials, name = "serial" }: { serials: string[]; name?: string }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  const matches = useMemo(() => {
    const needle = query.trim().toUpperCase();
    if (needle.length < 2 || picked) return [];
    return serials.filter((serial) => serial.includes(needle)).slice(0, 8);
  }, [query, picked, serials]);
  return (
    <div>
      <label className="field">Serial
        <input value={picked || query} onChange={(event) => { setPicked(""); setQuery(event.target.value.toUpperCase()); }} placeholder="Type part of the serial" autoCapitalize="characters" />
      </label>
      <input type="hidden" name={name} value={picked} />
      {matches.map((serial) => (
        <button key={serial} className="btn secondary" type="button" onClick={() => { setPicked(serial); setQuery(serial); }}>{serial}</button>
      ))}
    </div>
  );
}
