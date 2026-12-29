"use client";

import { useState } from "react";
import { ConfirmForm } from "@/components/confirm-form";
import { fleetOwnerFromCompany } from "@/lib/transport";
import { truckOwnerFieldsIssue, type CleanupItem } from "@/lib/truck-registry";
import { SimilarNameNotice, similarNameBlocksSave } from "@/components/similar-name-notice";

export function TruckCleanupRow({
  item,
  companies,
  trucks,
  existingNames = [],
}: {
  item: CleanupItem;
  companies: { id: string; name: string }[];
  trucks: { id: string; registration: string; owner: string }[];
  existingNames?: string[];
}) {
  const [owner, setOwner] = useState((item.ownerName || item.truckCompany || "").toUpperCase());
  const [company, setCompany] = useState((item.truckCompany || item.ownerName || "").toUpperCase());
  const [plate, setPlate] = useState(item.registration);
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const issue = (() => {
    if (!item.truckId) return "";
    const mapped = fleetOwnerFromCompany(company || owner);
    return truckOwnerFieldsIssue({
      ownerName: owner,
      ownerCompany: mapped.ownerCompany,
      ownerOther: mapped.ownerOther,
      truckCompany: company,
      transporterName: owner,
    }) || "";
  })();
  const mergeChoices = trucks.filter((truck) => truck.id !== item.truckId);

  return (
    <tr>
      <td>
        {item.registration}
        <div className="muted">{item.kind.replace(/-/g, " ")}</div>
      </td>
      <td>{item.ownerName || "—"}</td>
      <td>{item.truckCompany || item.ownerOther || item.transporterName || "—"}</td>
      <td>
        {item.reasons.map((reason) => <div key={reason}>{reason}</div>)}
        {item.related.length ? <div className="muted">{item.related.join(" · ")}</div> : null}
      </td>
      <td>
        {item.truckId ? (
          <>
            <form
              className="row"
              action="/api/transport/truck-cleanup"
              method="post"
              onSubmit={(event) => {
                const unchanged = owner.trim().toUpperCase() === (item.ownerName || item.truckCompany || "").trim().toUpperCase();
                if (!issue && (unchanged || !similarNameBlocksSave(owner, existingNames, true, confirmSimilar))) return;
                event.preventDefault();
              }}
            >
              <input type="hidden" name="action" value="edit" />
              <input type="hidden" name="id" value={item.truckId} />
              <input name="registration" value={plate} onChange={(event) => setPlate(event.target.value)} aria-label={`Registration for ${item.registration}`} />
              <input name="ownerName" required value={owner} onChange={(event) => setOwner(event.target.value.toUpperCase())} autoCapitalize="characters" aria-label={`Truck Owner for ${item.registration}`} />
              <select name="truckCompany" required value={company} onChange={(event) => setCompany(event.target.value)} aria-label={`Truck Company for ${item.registration}`}>
                <option value="">Choose company</option>
                {company && !companies.some((row) => row.name === company) ? <option value={company}>{company.toUpperCase()}</option> : null}
                {companies.map((row) => <option key={row.id} value={row.name}>{row.name.toUpperCase()}</option>)}
              </select>
              <button className="btn secondary tiny" type="submit">Edit</button>
              <label className="tick">
                <input type="checkbox" name="syncHistory" value="yes" defaultChecked />
                <span>Also update past fuel and Field Loading records for this truck</span>
              </label>
              <SimilarNameNotice value={owner} existingNames={existingNames} canConfirm confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setOwner} />
              {issue ? <p className="flash bad" role="alert">{issue}</p> : null}
            </form>
            <ConfirmForm action="/api/transport/truck-cleanup" subject={`truck ${item.registration}`}>
              <input type="hidden" name="action" value="delete" />
              <input type="hidden" name="id" value={item.truckId} />
              <button className="btn secondary tiny" type="submit">Delete</button>
            </ConfirmForm>
            <form action="/api/transport/truck-cleanup" method="post">
              <input type="hidden" name="action" value="archive" />
              <input type="hidden" name="id" value={item.truckId} />
              <button className="btn secondary tiny" type="submit">Archive</button>
            </form>
            {mergeChoices.length ? (
              <form className="row" action="/api/transport/truck-cleanup" method="post">
                <input type="hidden" name="action" value="merge" />
                <input type="hidden" name="id" value={item.truckId} />
                <select name="mergeIntoId" required defaultValue="" aria-label={`Merge ${item.registration} into`}>
                  <option value="">Merge into…</option>
                  {mergeChoices.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration} · {truck.owner}</option>)}
                </select>
                <button className="btn secondary tiny" type="submit">Merge</button>
              </form>
            ) : null}
          </>
        ) : (
          <p className="muted">Fix the Field Loading owner on the loading record, or register this plate under one owner.</p>
        )}
        {item.kind === "record-mismatch" && item.truckId && item.related[1] ? (
          <form action="/api/transport/truck-cleanup" method="post">
            <input type="hidden" name="action" value="align-record" />
            <input type="hidden" name="id" value={item.truckId} />
            <input type="hidden" name="source" value={item.related[0] || ""} />
            <input type="hidden" name="recordId" value={item.related[1]} />
            <button className="btn secondary tiny" type="submit">Use registered owner</button>
          </form>
        ) : null}
      </td>
    </tr>
  );
}
