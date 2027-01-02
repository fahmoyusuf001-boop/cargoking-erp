"use client";

import { useMemo, useState } from "react";
import { DriverPhone } from "@/components/driver-phone";
import { FieldLoadingEdit } from "@/components/field-loading-edit";
import { GateOutChoice, TruckChangeDecision } from "@/components/gate-out-choice";
import { GatePassActions } from "@/components/gate-pass-actions";
import { SelectedPdfActions } from "@/components/selected-pdf-actions";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { formatNairobiDateTime } from "@/lib/dates";
import type { FieldGatePassView } from "@/server/field-loading";

export function GateOutBoard({
  passes,
  canConfirm,
  canDecideTruck,
  canEdit,
  staff,
  trucks,
  allowedOwners,
  back,
  printQuery,
}: {
  passes: FieldGatePassView[];
  canConfirm: boolean;
  canDecideTruck: boolean;
  canEdit: boolean;
  staff: { id: string; name: string }[];
  trucks: { id: string; plate: string; label: string; ownerName?: string }[];
  allowedOwners: string[];
  back: string;
  printQuery: string;
}) {
  const lineIds = useMemo(() => passes.flatMap((pass) => pass.lines.map((line) => line.lineId)), [passes]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const chosen = lineIds.filter((id) => selected[id]);
  const allOn = lineIds.length > 0 && lineIds.every((id) => selected[id]);
  const href = `/api/field-loading/pdf?${printQuery}${printQuery ? "&" : ""}selected=${encodeURIComponent(chosen.join(","))}`;

  return (
    <div className="gate-pass-list">
      <div className="row">
        <label className="tick">
          <input
            type="checkbox"
            checked={allOn}
            onChange={(event) => setSelected(Object.fromEntries(lineIds.map((id) => [id, event.target.checked])))}
            aria-label="Select all gate out rows"
          />
          Select all
        </label>
        <SelectedPdfActions href={href} fileName="Field_Loading_Awaiting_Gate_Out_selected.pdf" count={chosen.length} />
      </div>
      {passes.map((pass) => (
        <section key={pass.id} className="section gate-pass">
          <p className="label">{pass.reference}</p>
          <h2>{pass.location}</h2>
          <p className="muted">{pass.preparedByName} · {formatNairobiDateTime(pass.preparedAt)} · {pass.waiting} waiting</p>
          <p>{pass.notes || "Load in the order listed. Ground team to sign after loading."}</p>
          <GatePassActions id={pass.id} reference={pass.reference} fileName={pass.fileName} />
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th className="pick">Print</th>
                  <th>BL</th>
                  <th>Entry Number</th>
                  <th>Container</th>
                  <th>Consignee</th>
                  <th>Destination</th>
                  <th>Truck</th>
                  <th>Driver Number</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pass.lines.map((line) => (
                  <tr key={line.lineId}>
                    <td className="pick">
                      <label className="tick">
                        <input
                          type="checkbox"
                          checked={Boolean(selected[line.lineId])}
                          onChange={(event) => setSelected((current) => ({ ...current, [line.lineId]: event.target.checked }))}
                          aria-label={`Print ${line.blNumber} ${line.container || "Loose cargo"}`}
                        />
                      </label>
                    </td>
                    <td>{line.blNumber}</td>
                    <td>{line.entryNumber || "—"}</td>
                    <td>
                      {line.container || "Loose cargo"}
                      <SpecialCargoTag label={line.specialTag} />
                      {line.reservedByName ? <div><span className="pill amber">Reserved · {line.reservedByName}</span></div> : null}
                    </td>
                    <td className="consignee-cell">{line.consignee}</td>
                    <td className="destination-cell">{line.destination}</td>
                    <td>
                      {line.truck || "—"}
                      {line.pendingTruckChange ? <div className="muted">Pending: {line.pendingTruckChange.requestedPlate} · waiting for Admin{line.pendingTruckChange.reason ? ` · ${line.pendingTruckChange.reason}` : ""}</div> : null}
                    </td>
                    <td><DriverPhone phone={line.driverPhone} /></td>
                    <td>{line.gatedOut ? "Out" : line.pendingTruckChange ? "Waiting · truck change" : "Waiting"}</td>
                    <td>
                      {canEdit ? (
                        <FieldLoadingEdit
                          line={{
                            loadingId: line.loadingId,
                            lineId: line.lineId,
                            gatePassId: pass.id,
                            container: line.container,
                            plate: line.truck,
                            ownerName: line.ownerName,
                            ownerPhone: line.ownerPhone,
                            driverPhone: line.driverPhone,
                            source: line.source,
                            truckId: line.truckId,
                            loadedOn: line.loadedOn,
                            loadedByName: line.loadedByName,
                            transportCompany: line.transportCompany,
                            notes: line.notes,
                            passNotes: line.passNotes,
                            pendingTruckChange: Boolean(line.pendingTruckChange),
                          }}
                          label={`${line.blNumber} · ${line.container || "Loose cargo"}`}
                          back={back}
                          staff={staff}
                          trucks={trucks}
                          reservedBy={line.reservedByName}
                          allowedOwners={allowedOwners}
                          missingPhone={!line.driverPhone || line.driverPhone === "—"}
                        />
                      ) : null}
                      {line.pendingTruckChange && canDecideTruck ? <TruckChangeDecision requestId={line.pendingTruckChange.id} back={back} /> : null}
                      {canConfirm && !line.gatedOut ? (
                        <GateOutChoice
                          gatePassId={pass.id}
                          back={back}
                          lineId={line.lineId}
                          label={`${line.blNumber} · ${line.container || "Loose cargo"}`}
                          currentTruck={line.truck}
                          pending={Boolean(line.pendingTruckChange)}
                          trucks={trucks}
                          reservedBy={line.reservedByName}
                          allowedOwners={allowedOwners}
                          containerNumber={line.container}
                        />
                      ) : line.gatedOut ? <span className="muted">Out</span> : line.pendingTruckChange ? <span className="muted">Waiting for Admin</span> : <span className="muted">View only</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canConfirm && pass.waiting > 0 ? (
            <GateOutChoice
              slip
              gatePassId={pass.id}
              back={back}
              label={pass.reference}
              currentTruck=""
              trucks={trucks}
              allowedOwners={allowedOwners}
              slipPending={pass.lines.some((line) => !line.gatedOut && line.pendingTruckChange)}
              slipLines={pass.lines.filter((line) => !line.gatedOut).map((line) => ({
                lineId: line.lineId,
                label: `${line.blNumber} · ${line.container || "Loose cargo"}`,
                truck: line.truck,
                pending: Boolean(line.pendingTruckChange),
                reservedByName: line.reservedByName,
                container: line.container,
              }))}
            />
          ) : null}
        </section>
      ))}
    </div>
  );
}
