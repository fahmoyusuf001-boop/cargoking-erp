"use client";

import { Fragment, memo, useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { ContainerSummaryText } from "@/components/container-summary";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { SelectedPdfActions } from "@/components/selected-pdf-actions";
import { TruckPick } from "@/components/truck-pick";
import {
  combinePlanFields,
  planColumnCount,
  planLocationsMixed,
  planPickKey,
  selectedBlIds,
  selectedPicksForBl,
  selectedPlanPicks,
  type PlanPick,
} from "@/lib/field-loading-plan";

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
  containerReservations?: Record<string, string>;
  specialTags?: Record<string, string>;
  containerBadge: string;
  doDate: string | null;
  daysWaiting: number | null;
  late: boolean;
  entryNumber: string;
  portDate: string | null;
  portEstimated: boolean;
};

function fieldsFromForm(form: HTMLFormElement): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of new FormData(form).entries()) {
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

function postPlan(fields: Record<string, string>) {
  const form = document.createElement("form");
  form.method = "post";
  form.action = "/api/field-loading";
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

function PlanSharedFields({
  staff,
  today,
}: {
  staff: { id: string; name: string }[];
  today: string;
}) {
  return (
    <div className="plan-shared">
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
    </div>
  );
}

const PendingPlanRow = memo(function PendingPlanRow({
  row,
  printed,
  canConfirm,
  blOn,
  selectedMarks,
  onPrint,
  onToggleBl,
  onToggle,
}: {
  row: PlanRow;
  printed: boolean;
  canConfirm: boolean;
  blOn: boolean;
  selectedMarks: string;
  onPrint: (id: string, on: boolean) => void;
  onToggleBl: (row: PlanRow, on: boolean) => void;
  onToggle: (key: string, on: boolean) => void;
}) {
  const selected = useMemo(() => {
    const marks = new Set(selectedMarks ? selectedMarks.split("\n") : []);
    return marks;
  }, [selectedMarks]);
  return (
    <tr className={[row.late ? "entry-alert" : "", blOn ? "plan-open" : ""].filter(Boolean).join(" ") || undefined}>
      <td className="pick">
        <label className="tick">
          <input type="checkbox" checked={printed} onChange={(event) => onPrint(row.id, event.target.checked)} aria-label={`Print ${row.blNumber}`} />
        </label>
      </td>
      {canConfirm ? (
        <td className="pick">
          <label className="tick">
            <input type="checkbox" checked={blOn} onChange={(event) => onToggleBl(row, event.target.checked)} aria-label={`Select ${row.blNumber}`} />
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
                checked={selected.has(planPickKey(row.id, number))}
                onChange={(event) => onToggle(planPickKey(row.id, number), event.target.checked)}
              />
            ) : null}
            <ContainerSummaryText text={row.containerLabels[index] || number} />
            <SpecialCargoTag label={row.specialTags?.[number]} />
            {row.containerReservations?.[number] ? <span className="pill amber">Reserved · {row.containerReservations[number]}</span> : null}
          </label>
        )) : (
          <label className="plan-container">
            {canConfirm ? (
              <input type="checkbox" checked={selected.has(planPickKey(row.id, ""))} onChange={(event) => onToggle(planPickKey(row.id, ""), event.target.checked)} />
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
  );
});

function InlinePlanForm({
  row,
  picks,
  staff,
  trucks,
  allowedOwners,
  today,
  formRef,
}: {
  row: PlanRow;
  picks: PlanPick[];
  staff: { id: string; name: string }[];
  trucks: { id: string; plate: string; label: string; ownerName?: string }[];
  allowedOwners: string[];
  today: string;
  formRef: (node: HTMLFormElement | null) => void;
}) {
  return (
    <form ref={formRef} className="plan-inline" action="/api/field-loading" method="post">
      <input type="hidden" name="action" value="plan" />
      <input type="hidden" name="back" value="/field-loading?tab=gateout" />
      <div className="plan-inline-head">
        <h2>Loading plan · {row.blNumber}</h2>
        <p className="muted">Assign a truck to each selected container, then save this BL. Unselected containers stay in Pending Loading.</p>
      </div>
      {picks.map((item, index) => (
        <div key={item.key} className="plan-line plan-inline-line">
          <input type="hidden" name={`pick_${index}`} value={item.key} />
          <input type="hidden" name={`load_${index}`} value="yes" />
          <input type="hidden" name={`container_${index}`} value={item.container} />
          <p className="plan-inline-label"><b>{item.blNumber}</b> · <ContainerSummaryText text={item.label} /> · {item.locationKey === "unassigned" ? "Unassigned" : item.location}</p>
          {row.containerReservations?.[item.container] ? <p className="pill amber">Reserved · {row.containerReservations[item.container]}</p> : null}
          <TruckPick index={index} trucks={trucks} reservedBy={row.containerReservations?.[item.container]} allowedOwners={allowedOwners} containerNumber={item.container} />
        </div>
      ))}
      <PlanSharedFields staff={staff} today={today} />
      <button className="btn" type="submit">Save loading plan</button>
    </form>
  );
}

export function FieldLoadingPlan({
  rows,
  staff,
  trucks,
  allowedOwners,
  today,
  canConfirm,
  printQuery,
}: {
  rows: PlanRow[];
  staff: { id: string; name: string }[];
  trucks: { id: string; plate: string; label: string; ownerName?: string }[];
  allowedOwners: string[];
  today: string;
  back: string;
  canConfirm: boolean;
  printQuery: string;
}) {
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [printed, setPrinted] = useState<Record<string, boolean>>({});
  const formRefs = useRef<Record<string, HTMLFormElement | null>>({});
  const printIds = rows.filter((row) => printed[row.id]).map((row) => row.id);
  const printHref = `/api/field-loading/pdf?${printQuery}${printQuery ? "&" : ""}selected=${encodeURIComponent(printIds.join(","))}`;
  const allPrinted = rows.length > 0 && rows.every((row) => printed[row.id]);
  const chosen = useMemo(() => selectedPlanPicks(rows, selected), [rows, selected]);
  const mixed = planLocationsMixed(chosen);
  const chosenBlIds = selectedBlIds(chosen);
  const columns = planColumnCount(canConfirm);
  const combineReady = chosenBlIds.length > 1 && !mixed;

  const onPrint = useCallback((id: string, on: boolean) => {
    setPrinted((current) => ({ ...current, [id]: on }));
  }, []);

  const onToggle = useCallback((key: string, on: boolean) => {
    setSelected((current) => ({ ...current, [key]: on }));
  }, []);

  const onToggleBl = useCallback((row: PlanRow, on: boolean) => {
    const keys = row.containers.length ? row.containers.map((number) => planPickKey(row.id, number)) : [planPickKey(row.id, "")];
    setSelected((current) => {
      const next = { ...current };
      for (const key of keys) next[key] = on;
      return next;
    });
  }, []);

  function saveCombined(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!combineReady) return;
    const groups: Record<string, string>[] = [];
    for (const blId of chosenBlIds) {
      const form = formRefs.current[blId];
      if (!form) return;
      if (!form.reportValidity()) {
        form.scrollIntoView({ block: "nearest", behavior: "smooth" });
        return;
      }
      groups.push(fieldsFromForm(form));
    }
    const shared = fieldsFromForm(event.currentTarget);
    postPlan(combinePlanFields(groups, {
      action: "plan",
      back: "/field-loading?tab=gateout",
      loadedOn: shared.loadedOn || "",
      loadedById: shared.loadedById || "",
      loadedByName: shared.loadedByName || "",
      transportCompany: shared.transportCompany || "",
      notes: shared.notes || "",
    }));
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
      {canConfirm && chosen.length ? (
        <form className="plan-sticky" action="/api/field-loading" method="post" onSubmit={saveCombined}>
          <div className="plan-sticky-copy">
            <b>{chosenBlIds.length} {chosenBlIds.length === 1 ? "BL" : "BLs"} · {chosen.length} {chosen.length === 1 ? "container" : "containers"} selected</b>
            <span className="muted">
              {chosenBlIds.length === 1
                ? "Assign trucks in the form under this BL. Select more BLs at the same location to put them on one gate pass."
                : mixed
                  ? "A loading plan can only include files at the same location."
                  : `Same location · ${chosen[0].locationKey === "unassigned" ? "Unassigned" : chosen[0].location}. Combined save uses the trucks entered under each BL.`}
            </span>
            {mixed ? <span className="flash bad">A loading plan can only include files at the same location.</span> : null}
          </div>
          {chosenBlIds.length > 1 ? (
            <>
              <PlanSharedFields staff={staff} today={today} />
              <button className="btn" type="submit" disabled={!combineReady}>Save combined loading plan</button>
            </>
          ) : null}
        </form>
      ) : null}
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
            {rows.map((row) => {
              const picks = selectedPicksForBl(row, selected);
              const keys = row.containers.length ? row.containers.map((number) => planPickKey(row.id, number)) : [planPickKey(row.id, "")];
              const selectedMarks = keys.filter((key) => selected[key]).join("\n");
              const blOn = keys.length > 0 && keys.every((key) => selected[key]);
              return (
                <Fragment key={row.id}>
                  <PendingPlanRow
                    row={row}
                    printed={Boolean(printed[row.id])}
                    canConfirm={canConfirm}
                    blOn={blOn}
                    selectedMarks={selectedMarks}
                    onPrint={onPrint}
                    onToggleBl={onToggleBl}
                    onToggle={onToggle}
                  />
                  {canConfirm && picks.length ? (
                    <tr className="plan-inline-row">
                      <td colSpan={columns}>
                        <InlinePlanForm
                          row={row}
                          picks={picks}
                          staff={staff}
                          trucks={trucks}
                          allowedOwners={allowedOwners}
                          today={today}
                          formRef={(node) => { formRefs.current[row.id] = node; }}
                        />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {canConfirm ? null : <p className="muted">You can look. Preparing a loading plan needs Delivery Order access, or Admin or Super Admin.</p>}
    </>
  );
}
