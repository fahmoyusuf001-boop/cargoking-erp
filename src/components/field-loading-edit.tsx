"use client";

import { useEffect, useState } from "react";
import { SimilarNameNotice, similarNameBlocksSave } from "@/components/similar-name-notice";
import { TruckPick } from "@/components/truck-pick";
import type { FieldLoadingEditLine } from "@/server/field-loading";

export function FieldLoadingEdit({
  line,
  label,
  back,
  staff,
  trucks,
  reservedBy,
  allowedOwners,
  missingPhone,
}: {
  line: FieldLoadingEditLine;
  label: string;
  back: string;
  staff: { id: string; name: string }[];
  trucks: { id: string; plate: string; label: string; owner?: string; company?: string; ownerName?: string }[];
  reservedBy?: string;
  allowedOwners?: string[];
  missingPhone?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [ownerDraft, setOwnerDraft] = useState((line.ownerName || "").toUpperCase());
  const [existingNames, setExistingNames] = useState<string[]>([]);
  const [canConfirmSimilar, setCanConfirmSimilar] = useState(false);
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  useEffect(() => {
    if (!open) return;
    fetch("/api/transport/owner-names").then((response) => response.json()).then((body: { names?: string[]; canConfirmSimilar?: boolean }) => {
      setExistingNames(body.names || []);
      setCanConfirmSimilar(Boolean(body.canConfirmSimilar));
    }).catch(() => undefined);
  }, [open]);
  const registered = Boolean(line.truckId) || line.source === "REGISTERED";
  const current = trucks.find((truck) => truck.id === line.truckId || truck.plate === line.plate);
  return (
    <>
      <button className="btn secondary tiny" type="button" onClick={() => setOpen(true)}>
        {missingPhone ? "Add driver number" : "Edit"}
      </button>
      {open ? (
        <div className="modal-back" role="presentation" onClick={() => setOpen(false)}>
          <div className="modal gate-choice" role="dialog" aria-modal="true" aria-labelledby={`edit-${line.lineId}`} onClick={(event) => event.stopPropagation()}>
            <p id={`edit-${line.lineId}`}>Edit Field Loading · {label}</p>
            <p className="muted">Saving does not change Gate Out or delivery status. By default only this loading line is updated.</p>
            <form action="/api/field-loading" method="post" onSubmit={(event) => {
              const unchanged = ownerDraft.trim().toUpperCase() === (line.ownerName || "").trim().toUpperCase();
              if (!registered && !unchanged && similarNameBlocksSave(ownerDraft, existingNames, canConfirmSimilar, confirmSimilar)) event.preventDefault();
            }}>
              <div className="gate-choice-scroll">
              <input type="hidden" name="action" value="edit" />
              <input type="hidden" name="loadingId" value={line.loadingId} />
              <input type="hidden" name="lineId" value={line.lineId} />
              <input type="hidden" name="back" value={back} />
              <label className="field">Driver number
                <input name="phone_0" defaultValue={line.ownerPhone || (line.driverPhone === "—" ? "" : line.driverPhone)} placeholder="Phone number" inputMode="tel" />
              </label>
              <p>Current truck <b>{line.plate || "—"}</b>{line.ownerName ? ` · ${line.ownerName}` : ""}</p>
              {line.pendingTruckChange ? (
                <>
                  <p className="flash bad">A truck change is waiting. Approve or reject it before changing the truck. You can still add the driver number.</p>
                  <input type="hidden" name="truckMode_0" value={registered ? "registered" : "other"} />
                  <input type="hidden" name="truck_0" value={line.plate} />
                  <input type="hidden" name="truckId_0" value={line.truckId || ""} />
                  {registered ? (
                    <p className="muted">Owner {current?.owner || line.ownerName || "from the registered truck"}{current?.company ? ` · Company ${current.company}` : ""}. This stays fixed unless Admin changes the truck.</p>
                  ) : (
                    <label className="field">Truck owner
                      <input name="owner_0" value={ownerDraft} placeholder="Owner name / company" autoCapitalize="characters" onChange={(event) => setOwnerDraft(event.target.value.toUpperCase())} />
                      {ownerDraft.trim().toUpperCase() === (line.ownerName || "").trim().toUpperCase() ? null : <SimilarNameNotice value={ownerDraft} existingNames={existingNames} canConfirm={canConfirmSimilar} confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setOwnerDraft} />}
                    </label>
                  )}
                </>
              ) : (
                <TruckPick index={0} trucks={trucks} reservedBy={reservedBy} allowedOwners={allowedOwners} containerNumber={line.container} initial={{ mode: registered ? "registered" : "other", plate: line.plate, truckId: line.truckId || "", ownerName: line.ownerName }} />
              )}
              <label className="tick">
                <input type="checkbox" name="updateFleet" value="yes" />
                <span>Also update the fleet driver number. The truck owner stays the registered owner unless Admin changes it on the truck record.</span>
              </label>
              <label className="field">Loading date
                <input type="date" name="loadedOn" required defaultValue={line.loadedOn} />
              </label>
              <label className="field">Who loaded
                <select name="loadedById" defaultValue="">
                  <option value="">Keep or type a name</option>
                  {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select>
              </label>
              <label className="field">Or type a name
                <input name="loadedByName" defaultValue={line.loadedByName} />
              </label>
              <label className="field">Transport company
                <input name="transportCompany" defaultValue={line.transportCompany} />
              </label>
              <label className="field">Notes
                <input name="notes" defaultValue={line.notes} />
              </label>
              {line.gatePassId ? (
                <label className="field">Gate pass notes
                  <input name="passNotes" defaultValue={line.passNotes} />
                </label>
              ) : null}
              </div>
              <div className="row">
                <button className="btn" type="submit">Save details</button>
                <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
