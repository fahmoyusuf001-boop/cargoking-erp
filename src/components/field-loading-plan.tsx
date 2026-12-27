"use client";

import { useMemo, useState } from "react";
import { ContainerSummaryText } from "@/components/container-summary";
import { SelectedPdfActions } from "@/components/selected-pdf-actions";
import { TruckPick } from "@/components/truck-pick";

export type PlanRow = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  locationKey: string;
  location: string;
  destination: string;
  containers: string[];
  containerLabels: string[];
  containerBadge: string;
  doDate: string | null;
  daysWaiting: number | null;
  late: boolean;
  entryNumber: string;
  portDate: string | null;
  portEstimated: boolean;
};

type PickItem = { key: string; blId: string; container: string; label: string; locationKey: string; location: string; blNumber: string };

export function FieldLoadingPlan({
  rows,
  staff,
  trucks,
  today,
  back,
  canConfirm,
  printQuery,
}: {
  rows: PlanRow[];
  staff: { id: string; name: string }[];
  trucks: { id: string; plate: string; label: string }[];
  today: string;
  back: string;
  canConfirm: boolean;
  printQuery: string;
}) {
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [printed, setPrinted] = useState<Record<string, boolean>>({});
  const printIds = rows.filter((row) => printed[row.id]).map((row) => row.id);
  const printHref = `/api/field-loading/pdf?${printQuery}${printQuery ? "&" : ""}selected=${encodeURIComponent(printIds.join(","))}`;
  const allPrinted = rows.length > 0 && rows.every((row) => printed[row.id]);
  const items = useMemo(() => {
    const list: PickItem[] = [];
    for (const row of rows) {
      if (!row.containers.length) {
        list.push({ key: `${row.id}|`, blId: row.id, container: "", label: "Loose cargo", locationKey: row.locationKey, location: row.location, blNumber: row.blNumber });
        continue;
      }
      row.containers.forEach((number, index) => {
        list.push({
          key: `${row.id}|${number}`,
          blId: row.id,
          container: number,
          label: row.containerLabels[index] || number,
          locationKey: row.locationKey,
          location: row.location,
          blNumber: row.blNumber,
        });
      });
    }
    return list;
  }, [rows]);
  const chosen = items.filter((item) => selected[item.key]);
  const locations = [...new Set(chosen.map((item) => item.locationKey))];
  const mixed = locations.length > 1;

  function toggle(key: string, on: boolean) {
    setSelected((current) => ({ ...current, [key]: on }));
  }

  function toggleBl(row: PlanRow, on: boolean) {
    const keys = row.containers.length ? row.containers.map((number) => `${row.id}|${number}`) : [`${row.id}|`];
    setSelected((current) => {
      const next = { ...current };
      for (const key of keys) next[key] = on;
      return next;
    });
  }

  function blChecked(row: PlanRow): boolean {
    const keys = row.containers.length ? row.containers.map((number) => `${row.id}|${number}`) : [`${row.id}|`];
    return keys.length > 0 && keys.every((key) => selected[key]);
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <label className="tick">
          <input type="checkbox" checked={allPrinted} onChange={(event) => {
            const on = event.target.checked;
            setPrinted(Object.fromEntries(rows.map((row) => [row.id, on])));
          }} aria-label="Select all pending rows" />
          Select all
        </label>
        <SelectedPdfActions href={printHref} fileName="Field_Loading_Pending_Loading_selected.pdf" count={printIds.length} />
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th className="pick">Print</th>
              {canConfirm ? <th className="pick">Plan</th> : null}
              <th>BL no</th>
              <th>Client</th>
              <th>Consignee</th>
              <th>Location</th>
              <th>Destination</th>
              <th>Containers</th>
              <th>Discharge / Gate in</th>
              <th>Entry no</th>
              <th>D.O. date</th>
              <th>Days waiting</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={row.late ? "entry-alert" : undefined}>
                <td className="pick">
                  <label className="tick">
                    <input type="checkbox" checked={Boolean(printed[row.id])} onChange={(event) => setPrinted((current) => ({ ...current, [row.id]: event.target.checked }))} aria-label={`Print ${row.blNumber}`} />
                  </label>
                </td>
                {canConfirm ? (
                  <td className="pick">
                    <label className="tick">
                      <input type="checkbox" checked={blChecked(row)} onChange={(event) => toggleBl(row, event.target.checked)} aria-label={`Select ${row.blNumber}`} />
                    </label>
                  </td>
                ) : null}
                <td>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</td>
                <td>{row.client}</td>
                <td>{row.consignee}</td>
                <td>{row.locationKey === "unassigned" ? "—" : row.location}</td>
                <td className="destination-cell">{row.destination}</td>
                <td>
                  {row.containers.length ? row.containers.map((number, index) => (
                    <label key={number} className="plan-container">
                      {canConfirm ? (
                        <input
                          type="checkbox"
                          checked={Boolean(selected[`${row.id}|${number}`])}
                          onChange={(event) => toggle(`${row.id}|${number}`, event.target.checked)}
                        />
                      ) : null}
                      <ContainerSummaryText text={row.containerLabels[index] || number} />
                    </label>
                  )) : (
                    <label className="plan-container">
                      {canConfirm ? (
                        <input type="checkbox" checked={Boolean(selected[`${row.id}|`])} onChange={(event) => toggle(`${row.id}|`, event.target.checked)} />
                      ) : null}
                      Loose cargo
                    </label>
                  )}
                </td>
                <td>{row.portDate ? `${row.portDate}${row.portEstimated ? " Est." : ""}` : "—"}</td>
                <td>{row.entryNumber || "—"}</td>
                <td>{row.doDate || "—"}</td>
                <td>{row.daysWaiting == null ? "—" : row.daysWaiting}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canConfirm ? (
        <form className="section plan-form" action="/api/field-loading" method="post">
          <input type="hidden" name="action" value="plan" />
          <input type="hidden" name="back" value="/field-loading?tab=gateout" />
          <h2>Loading plan</h2>
          <p className="muted">Select individual containers, a whole BL, or several BLs at the same location. Assign a truck to each selected container, then save. Saving moves those containers to Awaiting Gate Out.</p>
          {!chosen.length ? <p className="muted">Tick the containers or BLs to put on this slip.</p> : null}
          {mixed ? <p className="flash bad">A loading plan can only include files at the same location.</p> : null}
          {chosen.map((item, index) => (
            <div key={item.key} className="plan-line">
              <input type="hidden" name={`pick_${index}`} value={item.key} />
              <input type="hidden" name={`load_${index}`} value="yes" />
              <input type="hidden" name={`container_${index}`} value={item.container} />
              <p><b>{item.blNumber}</b> · <ContainerSummaryText text={item.label} /> · {item.locationKey === "unassigned" ? "Unassigned" : item.location}</p>
              <p className="field">Truck for <ContainerSummaryText text={item.label} /></p>
              <TruckPick index={index} trucks={trucks} />
            </div>
          ))}
          {chosen.length ? (
            <>
              <label className="field">Loading date
                <input type="date" name="loadedOn" required defaultValue={today} max={today} />
              </label>
              <label className="field">Who loaded
                <select name="loadedById" defaultValue="">
                  <option value="">Choose a staff member</option>
                  {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select>
              </label>
              <label className="field">Or type a name if they are not a user
                <input name="loadedByName" placeholder="Name" />
              </label>
              <label className="field">Transport company
                <input name="transportCompany" placeholder="Optional" />
              </label>
              <label className="field">Notes
                <input name="notes" placeholder="Load in the order listed. Ground team to sign after loading." />
              </label>
              <button className="btn" type="submit" disabled={mixed}>Save loading plan</button>
            </>
          ) : null}
        </form>
      ) : <p className="muted">You can look. Preparing a loading plan needs Delivery Order access, or Admin or Super Admin.</p>}
    </>
  );
}
