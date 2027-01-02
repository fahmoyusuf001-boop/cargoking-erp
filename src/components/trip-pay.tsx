"use client";

import { useMemo, useState } from "react";
import { DocLink } from "@/components/file-link";
import { EMPTY_NOT_RETURNED, emptyReturnLabel, paymentProofIssues, tripAmountIssue, tripEirReady } from "@/lib/transport";
import { DRIVER_MILEAGE_AMOUNTS, DRIVER_MILEAGE_AMOUNT_REQUIRED, DRIVER_MILEAGE_LOCKED, driverMileageAmountIssue } from "@/lib/driver-mileage";
import { tripPrintHref, tripPrintLabel } from "@/lib/transport-print";
import { TripTruckChangeButton } from "@/components/trip-truck-change";
import { TripDeleteButton } from "@/components/trip-delete";
import { SpecialCargoTag } from "@/components/special-cargo-tag";

export type PayableTrip = {
  id: string;
  date: string;
  container: string;
  specialTag?: string | null;
  rateNote?: string | null;
  fuelBadge?: string;
  pumpFuelBlock?: string;
  blNumber: string;
  containerBadge?: string;
  client: string;
  destination: string;
  truckLabel: string;
  base: number;
  overridden?: boolean;
  extra: number;
  fuel: number;
  driverMileage?: boolean;
  driverMileageAmount?: number;
  mileageLocked?: boolean;
  fuelPending: boolean;
  net: number;
  due: string;
  paid: boolean;
  open: boolean;
  alert: boolean;
  nairobi?: boolean;
  containerId?: string | null;
  eirAttached?: boolean;
  cargoType?: string | null;
  hasPayment?: boolean;
  pendingTruckChange?: boolean;
  pendingTripDelete?: boolean;
};

function ksh(value: number) {
  return `KSh ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function TripPayTable({ rows, canPay, canClose, canEdit, canOverrideMileageLock, canChangeTruck, canRequestTruckChange, canDeleteTrip, canRequestTripDelete, back, today, printHref }: { rows: PayableTrip[]; canPay: boolean; canClose: boolean; canEdit: boolean; canOverrideMileageLock?: boolean; canChangeTruck?: boolean; canRequestTruckChange?: boolean; canDeleteTrip?: boolean; canRequestTripDelete?: boolean; back: string; today: string; printHref?: string }) {
  const payable = rows.filter((row) => !row.paid && row.net > 0 && tripEirReady(row) && !row.pumpFuelBlock);
  const [picked, setPicked] = useState<string[]>([]);
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState({ base: "", extra: "", fuel: "", mileage: "no", mileageAmount: "" });
  const [editError, setEditError] = useState("");
  const [ask, setAsk] = useState(false);
  const [mode, setMode] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [hasFile, setHasFile] = useState(false);
  const selected = useMemo(() => payable.filter((row) => picked.includes(row.id)), [payable, picked]);
  const total = selected.reduce((sum, row) => sum + row.net, 0);
  const allOn = payable.length > 0 && payable.every((row) => picked.includes(row.id));
  const toggle = (id: string) => setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const netTotal = rows.reduce((sum, row) => sum + row.net, 0);
  const proofReady = paymentProofIssues({ mode, chequeNumber, confirmation, hasProof: hasFile }).length === 0;
  const printIds = selected.map((row) => row.id);
  const editingRow = rows.find((row) => row.id === editing);
  const mileageLockedNow = Boolean(editingRow?.mileageLocked) && !canOverrideMileageLock && Boolean(editingRow?.driverMileage);
  return (
    <>
      {printHref ? (
        <p>
          <DocLink className="btn secondary" href={tripPrintHref(printHref, printIds)}>{tripPrintLabel(printIds.length)}</DocLink>
        </p>
      ) : null}
      {canPay && selected.length ? (
        <div className="pay-bar">
          <span>{selected.length} trip{selected.length === 1 ? "" : "s"} selected · Total {ksh(total)}</span>
          <button className="btn" type="button" onClick={() => setAsk(true)}>Pay</button>
        </div>
      ) : null}
      {editError ? <p className="flash bad" role="alert">{editError}</p> : null}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{canPay ? <input type="checkbox" aria-label="Select all unpaid" checked={allOn} onChange={() => setPicked(allOn ? [] : payable.map((row) => row.id))} /> : null}</th>
              <th></th>
              <th>Loaded</th>
              <th>Truck</th>
              <th>Cargo</th>
              <th>Empty return</th>
              <th>BL</th>
              <th>Client</th>
              <th>Destination</th>
              <th>Base</th>
              <th>Extra</th>
              <th>Fuel</th>
              <th>Driver Mileage</th>
              <th>Net owed</th>
              <th>Due</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.paid ? <span className="pill green">Paid</span> : canPay && row.net > 0 && tripEirReady(row) && !row.pumpFuelBlock ? <input type="checkbox" aria-label={`Select ${row.truckLabel}`} checked={picked.includes(row.id)} onChange={() => toggle(row.id)} /> : null}
                </td>
                <td>{row.alert ? <span title={`${row.blNumber} still has a container not loaded`}>⚠️</span> : null}</td>
                <td>{row.date}</td>
                <td>
                  {row.truckLabel}
                  {row.pendingTruckChange ? <span className="pill amber" style={{ display: "block", marginTop: 4 }}>Truck change pending</span> : null}
                  {row.pendingTripDelete ? <span className="pill amber" style={{ display: "block", marginTop: 4 }}>Delete pending</span> : null}
                </td>
                <td>
                  {row.container}{row.fuelBadge ? <span className="pill green"> {row.fuelBadge}</span> : null}
                  <SpecialCargoTag label={row.specialTag} />
                  {row.rateNote ? <small style={{ display: "block" }}>{row.rateNote}</small> : null}
                  {row.pumpFuelBlock ? <small className="flash bad" style={{ display: "block" }}>{row.pumpFuelBlock}</small> : null}
                  {row.pumpFuelBlock && canEdit && !row.paid ? (
                    <form action="/api/transport/pump-fuel" method="post">
                      <input type="hidden" name="tripId" value={row.id} />
                      <input type="hidden" name="back" value={back} />
                      <button className="btn tiny" type="submit">Apply pump fuel</button>
                    </form>
                  ) : null}
                </td>
                <td>
                  {tripEirReady(row) ? (
                    <span className={row.cargoType === "LOOSE" ? "pill grey" : "pill green"}>{emptyReturnLabel({ containerId: row.containerId, eirAttached: Boolean(row.eirAttached), cargoType: row.cargoType })}</span>
                  ) : (
                    <>
                      <span className="pill red">{emptyReturnLabel({ containerId: row.containerId, eirAttached: false, cargoType: row.cargoType })}</span>
                      <small className="flash bad" style={{ display: "block" }}>{EMPTY_NOT_RETURNED}</small>
                    </>
                  )}
                </td>
                <td>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</td>
                <td>{row.client}</td>
                <td>{row.destination}</td>
                <td>
                  {editing === row.id ? <input form={`amounts-${row.id}`} name="baseRate" inputMode="decimal" value={draft.base} onChange={(event) => setDraft((current) => ({ ...current, base: event.target.value }))} aria-label={`Base for ${row.truckLabel}`} style={{ width: "7.5rem" }} /> : <>{ksh(row.base)}{row.overridden ? <small style={{ display: "block" }}>Overridden</small> : null}</>}
                </td>
                <td>
                  {editing === row.id ? <input form={`amounts-${row.id}`} name="extraTransport" inputMode="decimal" value={draft.extra} onChange={(event) => setDraft((current) => ({ ...current, extra: event.target.value }))} aria-label={`Extra for ${row.truckLabel}`} readOnly={row.nairobi} style={{ width: "7.5rem" }} /> : ksh(row.extra)}
                </td>
                <td>
                  {editing === row.id ? <input form={`amounts-${row.id}`} name="fuelTotal" inputMode="decimal" value={draft.fuel} onChange={(event) => setDraft((current) => ({ ...current, fuel: event.target.value }))} aria-label={`Fuel for ${row.truckLabel}`} style={{ width: "7.5rem" }} /> : <>{ksh(row.fuel)}{row.fuelPending ? " · waiting for a manager" : ""}</>}
                  {editing === row.id ? (
                    <div className="row">
                      <form
                        id={`amounts-${row.id}`}
                        action="/api/transport/amounts"
                        method="post"
                        onSubmit={(event) => {
                          const issue = tripAmountIssue({ ...draft, nairobi: row.nairobi });
                          if (issue) {
                            event.preventDefault();
                            setEditError(issue);
                            return;
                          }
                          if ((mileageLockedNow || draft.mileage === "yes") && driverMileageAmountIssue(draft.mileageAmount)) {
                            event.preventDefault();
                            setEditError(mileageLockedNow && !draft.mileageAmount ? DRIVER_MILEAGE_LOCKED : DRIVER_MILEAGE_AMOUNT_REQUIRED);
                          }
                        }}
                      >
                        <input type="hidden" name="tripId" value={row.id} />
                        <input type="hidden" name="back" value={back} />
                        <button className="btn tiny" type="submit">Save</button>
                      </form>
                      <button className="btn secondary tiny" type="button" onClick={() => { setEditing(""); setEditError(""); }}>Cancel</button>
                    </div>
                  ) : canEdit && !row.paid ? (
                    <button className="btn secondary tiny" type="button" style={{ display: "block", marginTop: 4 }} onClick={() => { setEditing(row.id); setDraft({ base: String(row.base), extra: String(row.extra), fuel: String(row.fuel), mileage: row.driverMileage ? "yes" : "no", mileageAmount: row.driverMileage ? String(row.driverMileageAmount || "") : "" }); setEditError(""); }}>Edit</button>
                  ) : null}
                </td>
                <td>
                  {editing === row.id ? (
                    <>
                      <select form={`amounts-${row.id}`} name="driverMileage" value={mileageLockedNow ? "yes" : draft.mileage} disabled={mileageLockedNow} onChange={(event) => setDraft((current) => ({ ...current, mileage: event.target.value, mileageAmount: event.target.value === "yes" ? current.mileageAmount : "" }))} aria-label={`Driver Mileage for ${row.truckLabel}`}>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                      {mileageLockedNow ? <input form={`amounts-${row.id}`} type="hidden" name="driverMileage" value="yes" /> : null}
                      {(mileageLockedNow || draft.mileage === "yes") ? (
                        <select form={`amounts-${row.id}`} name="driverMileageAmount" value={draft.mileageAmount} onChange={(event) => setDraft((current) => ({ ...current, mileageAmount: event.target.value }))} aria-label={`Driver Mileage amount for ${row.truckLabel}`} style={{ display: "block", marginTop: 4 }}>
                          <option value="">Choose amount</option>
                          {DRIVER_MILEAGE_AMOUNTS.map((amount) => <option key={amount} value={String(amount)}>{amount.toLocaleString("en-KE")}</option>)}
                        </select>
                      ) : <input form={`amounts-${row.id}`} type="hidden" name="driverMileageAmount" value="" />}
                      {row.mileageLocked && !canOverrideMileageLock ? <small style={{ display: "block" }}>Locked to Yes for this owner</small> : null}
                      {row.mileageLocked && canOverrideMileageLock ? <small style={{ display: "block" }}>Admin can change this, including No</small> : null}
                    </>
                  ) : row.driverMileage ? ksh(row.driverMileageAmount || 0) : "No"}
                </td>
                <td>{ksh(row.net)}</td>
                <td>{row.due}</td>
                <td>
                  {row.open && canClose && editing !== row.id ? (
                    <form action="/api/transport/close" method="post">
                      <input type="hidden" name="tripId" value={row.id} />
                      <input type="hidden" name="back" value={back} />
                      <button className="btn secondary tiny" type="submit">Close trip</button>
                    </form>
                  ) : null}
                  {!row.paid && !row.hasPayment && editing !== row.id && (canChangeTruck || canRequestTruckChange) ? (
                    <div style={{ marginTop: 4 }}>
                      <TripTruckChangeButton
                        tripId={row.id}
                        back={back}
                        mode={canChangeTruck ? "change" : "request"}
                        pending={row.pendingTruckChange}
                        paid={row.paid || row.hasPayment}
                      />
                    </div>
                  ) : null}
                  {!row.paid && !row.hasPayment && editing !== row.id && (canDeleteTrip || canRequestTripDelete) ? (
                    <div style={{ marginTop: 4 }}>
                      <TripDeleteButton
                        tripId={row.id}
                        back={back}
                        mode={canDeleteTrip ? "delete" : "request"}
                        pending={row.pendingTripDelete}
                        paid={row.paid || row.hasPayment}
                      />
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={13}>Total</td>
              <td>{ksh(netTotal)}</td>
              <td colSpan={2}></td>
            </tr>
          </tfoot>
        </table>
      </div>
      {ask ? (
        <div className="modal-back" role="presentation">
          <form className="modal" action="/api/transport/pay" method="post" encType="multipart/form-data" role="dialog" aria-modal="true">
            <input type="hidden" name="tripIds" value={selected.map((row) => row.id).join(",")} />
            <input type="hidden" name="amount" value={String(total)} />
            <input type="hidden" name="back" value={back} />
            <p>{selected.length} trip{selected.length === 1 ? "" : "s"} · {ksh(total)}</p>
            <p>Each trip is paid in full. The amount cannot be changed.</p>
            <label className="field">Date<input type="date" name="paidOn" required defaultValue={today} /></label>
            <fieldset className="choice">
              <legend>Mode of payment</legend>
              <label><input type="radio" name="mode" value="CASH" checked={mode === "CASH"} onChange={() => { setMode("CASH"); setHasFile(false); }} /> Cash</label>
              <label><input type="radio" name="mode" value="CHEQUE" checked={mode === "CHEQUE"} onChange={() => { setMode("CHEQUE"); setHasFile(false); }} /> Cheque</label>
              <label><input type="radio" name="mode" value="ONLINE" checked={mode === "ONLINE"} onChange={() => { setMode("ONLINE"); setHasFile(false); }} /> Online</label>
            </fieldset>
            {mode === "CASH" ? <label className="field">Withdrawal proof (required)<input name="proof" type="file" accept="application/pdf,image/*" required onChange={(event) => setHasFile(Boolean(event.target.files?.[0]))} /></label> : null}
            {mode === "CHEQUE" ? (
              <>
                <label className="field">Cheque number<input name="chequeNumber" required value={chequeNumber} onChange={(event) => setChequeNumber(event.target.value)} /></label>
                <label className="field">Cheque scan (optional)<input name="proof" type="file" accept="application/pdf,image/*" onChange={(event) => setHasFile(Boolean(event.target.files?.[0]))} /></label>
              </>
            ) : null}
            {mode === "ONLINE" ? (
              <>
                <label className="field">Confirmation message<textarea name="confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder="Paste the bank or M-Pesa message" /></label>
                <label className="field">Screenshot (or paste the message above)<input name="proof" type="file" accept="application/pdf,image/*" onChange={(event) => setHasFile(Boolean(event.target.files?.[0]))} /></label>
              </>
            ) : null}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setAsk(false)}>Cancel</button>
              <button className="btn" type="submit" disabled={!proofReady}>Confirm payment</button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
