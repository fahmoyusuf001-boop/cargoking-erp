"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CLEARANCE_STATIONS } from "@/lib/office";

export function StationChange({
  blId,
  blNumber,
  station,
  other,
}: {
  blId: string;
  blNumber: string;
  station: string;
  other: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(station === "OTHER" || !CLEARANCE_STATIONS.includes(station as (typeof CLEARANCE_STATIONS)[number]) ? (station === "OTHER" ? "OTHER" : station) : station);
  const [name, setName] = useState(other);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <>
      <button className="icon-btn" type="button" aria-label={`Edit station of clearance for ${blNumber}`} title="Edit station" onClick={() => { setChoice(station || "CNT/PORT CLEARANCE"); setName(other); setError(""); setOpen(true); }}>
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
      {open ? (
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="station-title">
            <h2 id="station-title">Station of clearance</h2>
            <p>{blNumber}</p>
            <label className="field">Station
              <select value={choice} onChange={(event) => setChoice(event.target.value)}>
                {CLEARANCE_STATIONS.map((item) => <option key={item} value={item}>{item}</option>)}
                <option value="OTHER">Other</option>
              </select>
            </label>
            {choice === "OTHER" ? (
              <label className="field">Station name
                <input value={name} onChange={(event) => setName(event.target.value)} required />
              </label>
            ) : null}
            {error ? <p className="flash bad">{error}</p> : null}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button
                className="btn"
                type="button"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  setError("");
                  const response = await fetch("/api/updates/station", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ blId, station: choice, other: name }),
                  });
                  const payload = (await response.json()) as { error?: string };
                  setPending(false);
                  if (!response.ok) {
                    setError(payload.error || "Could not save the station");
                    return;
                  }
                  setOpen(false);
                  router.refresh();
                }}
              >{pending ? "Saving" : "Save station"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
