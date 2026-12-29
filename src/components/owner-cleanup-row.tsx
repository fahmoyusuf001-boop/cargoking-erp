"use client";

import { useMemo, useState } from "react";
import {
  combineTargetName,
  renameTargetsIssue,
  resolveRenameTargets,
  usedAsLabel,
  type OwnerCompanyGroup,
} from "@/lib/owner-rename";
import { TWO_NAMES_MESSAGE } from "@/lib/truck-registry";

export function OwnerCleanupRow({
  group,
  companies,
  existingNames,
}: {
  group: OwnerCompanyGroup;
  companies: { id: string; name: string }[];
  existingNames: string[];
}) {
  const [newName, setNewName] = useState("");
  const [existingCompany, setExistingCompany] = useState("");
  const [confirmCombine, setConfirmCombine] = useState(false);
  const [combineHint, setCombineHint] = useState("");

  const preview = useMemo(() => {
    if (!newName.trim() && !existingCompany.trim()) return { issue: "", combineWith: "", targets: null as ReturnType<typeof resolveRenameTargets> | null };
    try {
      const targets = resolveRenameTargets({ fromName: group.name, newName, existingCompany, existingNames });
      const issue = renameTargetsIssue(targets) || "";
      const combineWith = combineTargetName(targets, group.name, existingNames) || "";
      return { issue, combineWith, targets };
    } catch (error) {
      return { issue: error instanceof Error ? error.message : TWO_NAMES_MESSAGE, combineWith: "", targets: null };
    }
  }, [newName, existingCompany, existingNames, group.name]);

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
              setCombineHint("");
            }}
            aria-label={`Existing company for ${group.name}`}
          >
            <option value="">Or choose existing company</option>
            {validCompanies.map((row) => <option key={row.id} value={row.name}>{row.name}</option>)}
          </select>
          <button className="btn secondary tiny" type="submit">Apply to {truckLabel}</button>
          <p className="muted" style={{ width: "100%" }}>This will update {truckLabel} under {group.name}.</p>
          {preview.issue ? <p className="flash bad" role="alert">{preview.issue}</p> : null}
          {combineHint ? <p className="flash bad" role="alert">{combineHint}</p> : null}
          {preview.combineWith ? (
            <label className="flash bad" style={{ width: "100%" }}>
              {preview.combineWith} already exists. These trucks will be combined with that owner/company.
              <span className="row" style={{ marginTop: 8 }}>
                <input
                  type="checkbox"
                  name="confirmCombine"
                  value="1"
                  checked={confirmCombine}
                  onChange={(event) => {
                    setConfirmCombine(event.target.checked);
                    if (event.target.checked) setCombineHint("");
                  }}
                />
                Combine with {preview.combineWith}
              </span>
            </label>
          ) : null}
        </form>
      </td>
    </tr>
  );
}
