"use client";

import { useState } from "react";

type Preview = {
  tripId: string;
  container: string;
  blNumber: string;
  truckPlate: string;
  truckOwner: string;
  loadedOn: string;
  baseRate: number | null;
  paid: boolean;
  pending: boolean;
  fuel: { linked: boolean; fuelTotal: number; fuelPending: boolean; records: { id: string; truckNumber: string; truckOwner: string; litres: number }[] };
};

export function TripDeleteButton({
  tripId,
  back,
  mode,
  pending,
  paid,
}: {
  tripId: string;
  back: string;
  mode: "delete" | "request";
  pending?: boolean;
  paid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [confirmFuel, setConfirmFuel] = useState(false);

  async function openModal() {
    setError("");
    setOpen(true);
    try {
      const response = await fetch(`/api/transport/trip-delete?tripId=${encodeURIComponent(tripId)}`);
      const body = await response.json() as Preview & { error?: string };
      if (!response.ok) {
        setError(body.error || "Could not load this trip");
        return;
      }
      setPreview(body);
    } catch {
      setError("Could not load this trip");
    }
  }

  if (paid || pending) return null;

  const fuelLinked = Boolean(preview?.fuel.linked);
  const canSubmit = Boolean(reason.trim()) && (!fuelLinked || mode === "request" || confirmFuel);

  return (
    <>
      <button className="btn secondary tiny" type="button" onClick={openModal}>
        {mode === "delete" ? "Delete trip" : "Request delete"}
      </button>
      {open ? (
        <div className="modal-back" role="presentation">
          <form
            className="modal"
            action="/api/transport/trip-delete"
            method="post"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`trip-delete-${tripId}`}
          >
            <input type="hidden" name="action" value={mode === "request" ? "request" : "delete"} />
            <input type="hidden" name="tripId" value={tripId} />
            <input type="hidden" name="back" value={back} />
            <p className="label" id={`trip-delete-${tripId}`}>{mode === "delete" ? "Delete trip" : "Request delete"}</p>
            {error ? <p className="flash bad" role="alert">{error}</p> : null}
            {preview ? (
              <>
                <p><b>{preview.container}</b> · {preview.blNumber}</p>
                <p>Truck <b>{preview.truckPlate || "—"}</b> · {preview.truckOwner || "No owner recorded"}</p>
                <p className="muted">Loaded {preview.loadedOn}{preview.baseRate != null ? ` · Base KSh ${preview.baseRate.toLocaleString("en-KE")}` : ""}</p>
                <p>Deleting this trip lets the team record the same container again. Fuel already pumped for the container is kept and fetched afresh on the new trip.</p>
                {preview.paid ? <p className="flash bad">A paid trip cannot be deleted.</p> : null}
                {preview.pending ? <p className="warn">A trip delete is already waiting for Admin on this trip.</p> : null}
                {fuelLinked ? (
                  <div className="warn">
                    <p>Fuel is linked to this trip{preview.fuel.fuelTotal > 0 ? ` (KSh ${preview.fuel.fuelTotal.toLocaleString("en-KE")})` : ""}{preview.fuel.fuelPending ? " · waiting for a manager" : ""}{preview.fuel.records.length ? ` · ${preview.fuel.records.length} fuel record${preview.fuel.records.length === 1 ? "" : "s"}` : ""}. The fuel record stays on the container after deletion.</p>
                    {mode === "delete" ? (
                      <label><input type="checkbox" name="confirmFuel" value="yes" checked={confirmFuel} onChange={(event) => setConfirmFuel(event.target.checked)} /> I confirm this unpaid trip has linked fuel and the trip can still be deleted. The fuel record will stay.</label>
                    ) : (
                      <p>Admin will be asked to confirm the linked fuel before approving.</p>
                    )}
                  </div>
                ) : null}
                <label className="field">Reason
                  <textarea name="reason" required value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Why this trip was recorded wrongly and must be entered afresh" />
                </label>
              </>
            ) : <p className="muted">Loading trip details…</p>}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn" type="submit" disabled={!preview || preview.paid || preview.pending || !canSubmit}>
                {mode === "delete" ? "Delete trip" : "Send request"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
