"use client";

import { useMemo, useState } from "react";
import {
  combineTargetName,
  renamePreviewText,
  renameTargetsIssue,
  resolveRenameTargets,
  usedAsLabel,
  type OwnerCompanyGroup,
} from "@/lib/owner-rename";
import { fleetClass } from "@/lib/truck-owner-lock";
import { TWO_NAMES_MESSAGE } from "@/lib/truck-registry";

export function OwnerCleanupRow({
  group,
  companies,
  existingNames,
  discountCompanies,
}: {
  group: OwnerCompanyGroup;
  companies: { id: string; name: string }[];
  existingNames: string[];
  discountCompanies: string[];
}) {
  const [newName, setNewName] = useState("");
  const [existingCompany, setExistingCompany] = useState("");
  const [confirmCombine, setConfirmCombine] = useState(false);
  const [confirmFleet, setConfirmFleet] = useState(false);
  const [discountKeep, setDiscountKeep] = useState("");
  const [conflictChoice, setConflictChoice] = useState("");
  const [combineHint, setCombineHint] = useState("");

  const preview = useMemo(() => {
    if (!newName.trim() && !existingCompany.trim()) {
      return { issue: "", combineWith: "", targets: null as ReturnType<typeof resolveRenameTargets> | null, previewText: "", fleetWarning: "", discountClash: false };
    }
    try {
      const targets = resolveRenameTargets({ fromName: group.name, newName, existingCompany, existingNames });
      const issue = renameTargetsIssue(targets) || "";
      const combineWith = combineTargetName(targets, group.name, existingNames) || "";
      const fleetWarning = fleetClass(group.name) !== fleetClass(targets.companyName) && (fleetClass(group.name) !== "OTHER" || fleetClass(targets.companyName) !== "OTHER")
        ? `This changes fleet classification from ${fleetClass(group.name)} to ${fleetClass(targets.companyName)}.`
        : "";
      const discountClash = discountCompanies.some((name) => name.trim().toLowerCase() === group.name.trim().toLowerCase())
        && discountCompanies.some((name) => name.trim().toLowerCase() === targets.companyName.trim().toLowerCase())
        && group.name.trim().toLowerCase() !== targets.companyName.trim().toLowerCase();
      return { issue, combineWith, targets, previewText: renamePreviewText(group.name, targets), fleetWarning, discountClash };
    } catch (error) {
      return { issue: error instanceof Error ? error.message : TWO_NAMES_MESSAGE, combineWith: "", targets: null, previewText: "", fleetWarning: "", discountClash: false };
    }
  }, [newName, existingCompany, existingNames, group.name, discountCompanies]);

  const truckLabel = `${group.truckCount} truck${group.truckCount === 1 ? "" : "s"}`;
  const validCompanies = companies.filter((row) => !renameTargetsIssue({ ownerName: row.name, companyName: row.name }));

  return (
    <tr>
      <td>
        <b>{group.name}</b>
        <div className="muted">{usedAsLabel(group)}</div>
      </td>
      <td>
        {truckLabel}
        {group.leftoverRecords && group.truckCount === 0 ? <div className="muted">Past records still use this name</div> : null}
      </td>
      <td>
        <form
          className="row"
          action="/api/transport/truck-cleanup"
          method="post"
          onSubmit={(event) => {
            if (preview.issue || !preview.targets) {
              event.preventDefault();
              return;
            }
            if (preview.combineWith && !confirmCombine) {
              event.preventDefault();
              setCombineHint(`Tick Combine with ${preview.combineWith} before applying.`);
              return;
            }
            if (preview.fleetWarning && !confirmFleet) {
              event.preventDefault();
              setCombineHint("Confirm the Cargoking or Nexus fleet change before applying.");
              return;
            }
            if (preview.discountClash && !discountKeep) {
              event.preventDefault();
              setCombineHint("Choose which fuel discount to keep before applying.");
              return;
            }
            if (!conflictChoice) {
              event.preventDefault();
              setCombineHint("Choose whether linked records with a different owner stay unchanged or are aligned to the truck.");
            }
          }}
        >
          <input type="hidden" name="action" value="rename" />
          <input type="hidden" name="fromName" value={group.name} />
          <input
            name="newName"
            value={newName}
            onChange={(event) => {
              setNewName(event.target.value);
              setConfirmCombine(false);
              setConfirmFleet(false);
              setCombineHint("");
            }}
            placeholder="New full name"
            aria-label={`New full name for ${group.name}`}
          />
          <select
            name="existingCompany"
            value={existingCompany}
            onChange={(event) => {
              setExistingCompany(event.target.value);
              setConfirmCombine(false);
              setConfirmFleet(false);
              setCombineHint("");
            }}
            aria-label={`Existing company for ${group.name}`}
          >
            <option value="">Or choose existing company</option>
            {validCompanies.map((row) => <option key={row.id} value={row.name}>{row.name}</option>)}
          </select>
          <button className="btn secondary tiny" type="submit">Apply to {truckLabel}</button>
          <p className="muted" style={{ width: "100%" }}>This will update {truckLabel} under {group.name}.</p>
          {preview.previewText ? <p className="muted" style={{ width: "100%" }}>{preview.previewText}</p> : null}
          {preview.issue ? <p className="flash bad" role="alert">{preview.issue}</p> : null}
          {combineHint ? <p className="flash bad" role="alert">{combineHint}</p> : null}
          {preview.combineWith ? (
            <label className="flash bad" style={{ width: "100%" }}>
              {preview.combineWith} already exists. These trucks will be combined with that owner/company.
              <span className="row" style={{ marginTop: 8 }}>
                <input type="checkbox" name="confirmCombine" value="1" checked={confirmCombine} onChange={(event) => { setConfirmCombine(event.target.checked); if (event.target.checked) setCombineHint(""); }} />
                Combine with {preview.combineWith}
              </span>
            </label>
          ) : null}
          {preview.fleetWarning ? (
            <label className="flash bad" style={{ width: "100%" }}>
              {preview.fleetWarning}
              <span className="row" style={{ marginTop: 8 }}>
                <input type="checkbox" name="confirmFleet" value="1" checked={confirmFleet} onChange={(event) => setConfirmFleet(event.target.checked)} />
                Confirm fleet classification change
              </span>
            </label>
          ) : null}
          {preview.discountClash ? (
            <label className="field" style={{ width: "100%" }}>Both names have fuel discounts. Keep
              <select name="discountKeep" value={discountKeep} onChange={(event) => setDiscountKeep(event.target.value)}>
                <option value="">Choose a discount</option>
                <option value="from">{group.name}</option>
                <option value="target">{preview.targets?.companyName}</option>
              </select>
            </label>
          ) : null}
          {preview.targets ? (
            <label className="field" style={{ width: "100%" }}>Linked records with a different owner
              <select name="conflictChoice" value={conflictChoice} onChange={(event) => setConflictChoice(event.target.value)}>
                <option value="">Choose what to do</option>
                <option value="leave">Leave those records unchanged</option>
                <option value="align">Align those records to the truck</option>
              </select>
            </label>
          ) : null}
        </form>
      </td>
    </tr>
  );
}
