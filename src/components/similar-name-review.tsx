"use client";

import { useState } from "react";
import { oneWordAlignedName, type SimilarNameGroup } from "@/lib/owner-align";

export function SimilarNameReview({ groups }: { groups: SimilarNameGroup[] }) {
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(groups.map((group) => [group.key, group.suggested])));
  if (!groups.length) return null;
  return (
    <section className="section">
      <h2>Align all similar names</h2>
      <p>These groups look like the same owner or company. Each group is ticked. Change the name to keep if needed, untick a group to leave it, or dismiss a group that is genuinely different. Apply aligns every ticked group together, including past records.</p>
      <form action="/api/transport/truck-cleanup" method="post">
        <input type="hidden" name="action" value="align-similar" />
        <table>
          <thead>
            <tr>
              <th>Align</th>
              <th>Names in this group</th>
              <th>Name to keep</th>
              <th>Why they match</th>
              <th>Dismiss</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr key={group.key}>
                <td><input type="checkbox" name={`align_${group.key}`} value="1" defaultChecked aria-label={`Align ${group.names.join(", ")}`} /></td>
                <td>{group.names.join(" · ")}</td>
                <td>
                  <input
                    name={`name_${group.key}`}
                    value={names[group.key] || ""}
                    onChange={(event) => setNames((current) => ({ ...current, [group.key]: event.target.value.toUpperCase() }))}
                    aria-label={`Name to keep for ${group.names.join(", ")}`}
                  />
                </td>
                <td className="muted">
                  {group.reasons.join(" ")}
                  {oneWordAlignedName(names[group.key] || group.suggested) ? <div>This kept name still needs two names.</div> : null}
                  {group.discounts && group.discounts.length > 1 ? (
                    <label className="field">These names have different fuel discounts. Keep
                      <select name={`discountKeep_${group.key}`} defaultValue="" required>
                        <option value="">Choose a discount</option>
                        {group.discounts.map((row) => <option key={row.id} value={row.id}>{row.companyName} · {row.discountPerLitre} · {row.cycleStart}</option>)}
                      </select>
                    </label>
                  ) : null}
                </td>
                <td>
                  <button className="btn secondary tiny" type="submit" name="action" value="dismiss-similar" formNoValidate onClick={(event) => {
                    const form = event.currentTarget.form;
                    if (!form) return;
                    const key = form.querySelector('input[name="groupKey"]') as HTMLInputElement | null;
                    if (key) key.value = group.key;
                  }}>Different</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <input type="hidden" name="groupKey" value="" />
        <button className="btn" type="submit">Apply ticked groups</button>
      </form>
    </section>
  );
}
