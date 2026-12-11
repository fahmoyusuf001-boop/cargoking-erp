"use client";

import { useRef, useState } from "react";
import { EntryNumberField } from "@/components/entry-number-field";
import { ENTRY_STATIONS, entryIssues } from "@/lib/office";

export function EntryRegistrationForm({
  blId,
  blNumber,
  registered,
  entryNumber,
  station,
  containers,
  serverError,
}: {
  blId: string;
  blNumber: string;
  registered: boolean;
  entryNumber: string;
  station: string;
  containers: { id: string; number: string; gatedInDate: string | null }[];
  gateInDate: string | null;
  serverError?: string;
}) {
  const [status, setStatus] = useState(registered ? "REGISTERED" : "NOT_REGISTERED");
  const [error, setError] = useState(serverError || "");
  const [ask, setAsk] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const registeredNow = status === "REGISTERED";

  return (
    <form
      ref={formRef}
      action="/api/updates/entry"
      method="post"
      className="grid"
      noValidate
      onSubmit={(event) => {
        if (formRef.current?.dataset.ok === "1") return;
        event.preventDefault();
        const data = new FormData(formRef.current || undefined);
        const issues = entryIssues({
          status: String(data.get("status") || ""),
          entryNumber: String(data.get("entryNumber") || ""),
          station: String(data.get("station") || ""),
          previousEntryNumber: entryNumber,
        });
        if (issues.length) {
          setError(issues.join(" "));
          return;
        }
        setError("");
        setAsk(true);
      }}
    >
      <input type="hidden" name="blId" value={blId} />
      <label>
        <input type="radio" name="status" value="NOT_REGISTERED" checked={!registeredNow} onChange={() => { setStatus("NOT_REGISTERED"); setError(""); }} /> Not Registered
      </label>
      <label>
        <input type="radio" name="status" value="REGISTERED" checked={registeredNow} onChange={() => setStatus("REGISTERED")} /> Entry Registered
      </label>
      {registeredNow ? (
        <>
          <EntryNumberField label="Entry Number" defaultValue={entryNumber} previous={entryNumber} required />
          <label className="field">Station of registration
            <select name="station" required defaultValue={station}>
              <option value="">Choose</option>
              {ENTRY_STATIONS.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
        </>
      ) : null}
      {containers.map((container) => (
        <label className="field" key={container.id}>Gated in · {container.number}
          <input type="date" name={`gate:${container.id}`} defaultValue={container.gatedInDate || ""} />
        </label>
      ))}
      {error ? <p className="flash bad" role="alert">{error}</p> : null}
      <button className="btn" type="submit">Save entry</button>
      {ask ? (
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true">
            <p>Are you sure you want to save entry on BL {blNumber}?</p>
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setAsk(false)}>Cancel</button>
              <button className="btn" type="button" onClick={() => { formRef.current!.dataset.ok = "1"; setAsk(false); formRef.current!.requestSubmit(); }}>Confirm</button>
            </div>
          </div>
        </div>
      ) : null}
    </form>
  );
}
