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
import { uniqueCompanyChoices } from "@/lib/owner-name";
import { SimilarNameNotice, similarNameBlocksSave } from "@/components/similar-name-notice";
import { fleetClass } from "@/lib/truck-owner-lock";
import { storeOwnerName } from "@/lib/transport";
import { TWO_NAMES_MESSAGE } from "@/lib/truck-registry";

export function OwnerCleanupRow({
  group,
  companies,
  existingNames,
  discountCompanies,
}: {
  group: OwnerCompanyGroup & { linkedConflicts?: number };
  companies: { id: string; name: string }[];
  existingNames: string[];
  discountCompanies: string[];
}) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [newName, setNewName] = useState("");
  const [existingCompany, setExistingCompany] = useState("");
  const [confirmCombine, setConfirmCombine] = useState(false);
  const [confirmFleet, setConfirmFleet] = useState(false);
  const [discountKeep, setDiscountKeep] = useState("");
  const [combineHint, setCombineHint] = useState("");
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const linkedConflicts = group.linkedConflicts || 0;

  const preview = useMemo(() => {
    const typed = mode === "new" ? newName : "";
    const chosen = mode === "existing" ? existingCompany : "";
    if (!typed.trim() && !chosen.trim()) {
      return { issue: "", combineWith: "", targets: null as ReturnType<typeof resolveRenameTargets> | null, previewText: "", fleetWarning: "", discountClash: false };
    }
    try {
      const targets = resolveRenameTargets({ fromName: group.name, newName: typed, existingCompany: chosen, existingNames });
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
  }, [mode, newName, existingCompany, existingNames, group.name, discountCompanies]);

  const truckLabel = `${group.truckCount} truck${group.truckCount === 1 ? "" : "s"}`;
  const validCompanies = uniqueCompanyChoices(companies).filter((row) => !renameTargetsIssue({ ownerName: row.label, companyName: row.label }));

  return (
    <tr>
      <td>
        <b>{storeOwnerName(group.name) || group.name}</b>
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
            if (mode === "new" && similarNameBlocksSave(newName, existingNames, true, confirmSimilar)) {
              event.preventDefault();
            }
          }}
        >
          <input type="hidden" name="action" value="rename" />
          <input type="hidden" name="fromName" value={group.name} />
          <label className="tick">
            <input type="radio" name="renameMode" checked={mode === "new"} onChange={() => { setMode("new"); setExistingCompany(""); setConfirmCombine(false); setCombineHint(""); }} />
            Type a new name
          </label>
          <label className="tick">
            <input type="radio" name="renameMode" checked={mode === "existing"} onChange={() => { setMode("existing"); setNewName(""); setConfirmCombine(false); setCombineHint(""); }} />
            Combine with an existing company
          </label>
          {mode === "new" ? (
            <input
              name="newName"
              value={newName}
              onChange={(event) => {
                setNewName(event.target.value.toUpperCase());
                setConfirmCombine(false);
                setConfirmFleet(false);
                setCombineHint("");
              }}
              placeholder="NEW FULL NAME"
              autoCapitalize="characters"
              aria-label={`New full name for ${group.name}`}
            />
          ) : (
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
              <option value="">Choose existing company</option>
              {validCompanies.map((row) => <option key={row.id} value={row.name}>{row.label}</option>)}
            </select>
          )}
          <button className="btn secondary tiny" type="submit">Apply to {truckLabel}</button>
          <p className="muted" style={{ width: "100%" }}>This updates owner and company fields that still say {storeOwnerName(group.name) || group.name}. A different owner name on the same truck stays.</p>
          {preview.previewText ? <p className="muted" style={{ width: "100%" }}>{preview.previewText}</p> : null}
          {mode === "new" ? <SimilarNameNotice value={newName} existingNames={existingNames.filter((name) => name !== group.name)} canConfirm confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={(name) => { setMode("existing"); setExistingCompany(existingNames.find((item) => item.toUpperCase() === name.toUpperCase()) || name); setNewName(""); }} /> : null}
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
          {linkedConflicts ? (
            <p className="muted" style={{ width: "100%" }}>{linkedConflicts} past record{linkedConflicts === 1 ? "" : "s"} on these trucks name a different owner and will be changed to the truck&apos;s owner.</p>
          ) : null}
        </form>
      </td>
    </tr>
  );
}

export function NearDuplicateRow({
  left,
  right,
  reason,
  discountCompanies,
}: {
  left: string;
  right: string;
  reason: string;
  discountCompanies: string[];
}) {
  const [keep, setKeep] = useState(right);
  const [confirmCombine, setConfirmCombine] = useState(false);
  const [discountKeep, setDiscountKeep] = useState("");
  const fromName = keep === left ? right : left;
  const discountClash = discountCompanies.some((name) => name.trim().toLowerCase() === left.trim().toLowerCase())
    && discountCompanies.some((name) => name.trim().toLowerCase() === right.trim().toLowerCase());
  return (
    <tr>
      <td>
        <b>{left}</b>
        <div className="muted">and {right}</div>
      </td>
      <td className="muted">{reason}</td>
      <td>
        <form
          className="row"
          action="/api/transport/truck-cleanup"
          method="post"
          onSubmit={(event) => {
            if (!confirmCombine) {
              event.preventDefault();
              return;
            }
            if (discountClash && !discountKeep) event.preventDefault();
          }}
        >
          <input type="hidden" name="action" value="rename" />
          <input type="hidden" name="force" value="1" />
          <input type="hidden" name="fromName" value={fromName} />
          <input type="hidden" name="existingCompany" value={keep} />
          <label className="field">Keep this name
            <select value={keep} onChange={(event) => { setKeep(event.target.value); setConfirmCombine(false); }}>
              <option value={left}>{left}</option>
              <option value={right}>{right}</option>
            </select>
          </label>
          <label className="tick">
            <input type="checkbox" name="confirmCombine" value="1" checked={confirmCombine} onChange={(event) => setConfirmCombine(event.target.checked)} />
            Combine {fromName} into {keep}
          </label>
          {discountClash ? (
            <label className="field">Both names have fuel discounts. Keep
              <select name="discountKeep" value={discountKeep} onChange={(event) => setDiscountKeep(event.target.value)}>
                <option value="">Choose a discount</option>
                <option value="from">{fromName}</option>
                <option value="target">{keep}</option>
              </select>
            </label>
          ) : null}
          <button className="btn secondary tiny" type="submit">Combine</button>
        </form>
      </td>
    </tr>
  );
}
