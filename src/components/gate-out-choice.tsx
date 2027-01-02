"use client";

import { useState } from "react";
import { TruckPick } from "@/components/truck-pick";

type LineChoice = {
  lineId: string;
  label: string;
  truck: string;
  pending: boolean;
  reservedByName?: string;
  container?: string;
};

export function GateOutChoice({
  gatePassId,
  back,
  lineId,
  label,
  currentTruck,
  pending,
  trucks,
  reservedBy,
  allowedOwners,
  containerNumber,
  slipLines,
  slip,
  slipPending,
}: {
  gatePassId: string;
  back: string;
  lineId?: string;
  label: string;
  currentTruck: string;
  pending?: boolean;
  trucks: { id: string; plate: string; label: string; ownerName?: string }[];
  reservedBy?: string;
  allowedOwners?: string[];
  containerNumber?: string;
  slipLines?: LineChoice[];
  slip?: boolean;
  slipPending?: boolean;
}) {
  const [step, setStep] = useState<"closed" | "choice" | "truck" | "pick">("closed");
  const [picked, setPicked] = useState<LineChoice | null>(lineId ? { lineId, label, truck: currentTruck, pending: Boolean(pending), reservedByName: reservedBy, container: containerNumber } : null);

  function close() {
    setStep("closed");
    if (!lineId) setPicked(null);
  }

  if (pending && lineId) {
    return <span className="pill amber">Truck change pending</span>;
  }

  return (
    <div>
      <button className={slip ? "btn" : "btn tiny"} type="button" onClick={() => setStep("choice")}>
        {slip ? "Confirm Gate Out for this slip" : "Confirm Gate Out"}
      </button>
      {step !== "closed" ? (
        <div className="modal-back" role="presentation" onClick={close}>
          <div className="modal gate-choice" role="dialog" aria-modal="true" aria-labelledby="gate-choice-title" onClick={(event) => event.stopPropagation()}>
            {step === "choice" ? (
              <>
                <p id="gate-choice-title">{slip ? "Choose what to do for this slip" : `Choose what to do for ${label}`}</p>
                <p className="muted">Nothing changes until you pick an option. Closing this box leaves the {slip ? "slip" : "container"} waiting.</p>
                <div className="gate-choice-actions">
                  <button
                    className="btn secondary"
                    type="button"
                    onClick={() => {
                      if (slip) setStep("pick");
                      else setStep("truck");
                    }}
                  >
                    Request to change Truck
                  </button>
                  {slip && slipPending ? (
                    <p className="flash bad">A truck change is waiting for Admin. The slip stays in Awaiting Gate Out with the original truck until that request is approved or rejected.</p>
                  ) : (
                    <form action="/api/field-loading" method="post">
                      <input type="hidden" name="action" value="gate-out" />
                      <input type="hidden" name="gatePassId" value={gatePassId} />
                      {lineId ? <input type="hidden" name="lineId" value={lineId} /> : null}
                      <input type="hidden" name="back" value={back} />
                      <button className="btn" type="submit">Gated Out Done</button>
                    </form>
                  )}
                  <button className="btn secondary" type="button" onClick={close}>Cancel</button>
                </div>
              </>
            ) : null}
            {step === "pick" ? (
              <>
                <p id="gate-choice-title">Choose the container whose truck should change</p>
                <p className="muted">Truck changes are per container. The original truck stays until Admin approves.</p>
                <div className="gate-choice-actions">
                  {(slipLines || []).filter((line) => !line.pending).map((line) => (
                    <button key={line.lineId} className="btn secondary" type="button" onClick={() => { setPicked(line); setStep("truck"); }}>
                      {line.label} · {line.truck || "—"}
                    </button>
                  ))}
                  <button className="btn secondary" type="button" onClick={close}>Cancel</button>
                </div>
              </>
            ) : null}
            {step === "truck" && picked ? (
              <form action="/api/field-loading" method="post">
                <p id="gate-choice-title">Request to change Truck</p>
                <p>Current truck <b>{picked.truck || "—"}</b></p>
                <p className="muted">{picked.label}. The container stays in Awaiting Gate Out with this truck until Admin approves.</p>
                <input type="hidden" name="action" value="truck-change" />
                <input type="hidden" name="gatePassId" value={gatePassId} />
                <input type="hidden" name="lineId" value={picked.lineId} />
                <input type="hidden" name="back" value={back} />
                <TruckPick index={0} trucks={trucks} reservedBy={picked.reservedByName || reservedBy} allowedOwners={allowedOwners} containerNumber={picked.container || containerNumber} />
                <label className="field">Reason
                  <input name="reason" placeholder="Optional" />
                </label>
                <div className="row">
                  <button className="btn" type="submit">Send request to Admin</button>
                  <button className="btn secondary" type="button" onClick={close}>Cancel</button>
                </div>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function TruckChangeDecision({ requestId, back }: { requestId: string; back: string }) {
  return (
    <div className="row">
      <form action="/api/field-loading" method="post">
        <input type="hidden" name="action" value="truck-decide" />
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="decision" value="APPROVE" />
        <input type="hidden" name="back" value={back} />
        <button className="btn tiny" type="submit">Approve truck change</button>
      </form>
      <form action="/api/field-loading" method="post">
        <input type="hidden" name="action" value="truck-decide" />
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="decision" value="REJECT" />
        <input type="hidden" name="back" value={back} />
        <button className="btn secondary tiny" type="submit">Reject</button>
      </form>
    </div>
  );
}
