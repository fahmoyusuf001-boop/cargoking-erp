"use client";

import { similarExistingName, similarNameMessage } from "@/lib/owner-name";

export function SimilarNameNotice({
  value,
  existingNames,
  canConfirm,
  confirmed,
  onConfirm,
  onUseExisting,
}: {
  value: string;
  existingNames: string[];
  canConfirm: boolean;
  confirmed: boolean;
  onConfirm: (next: boolean) => void;
  onUseExisting: (name: string) => void;
}) {
  const similar = similarExistingName(value, existingNames);
  if (!similar) return null;
  return (
    <div className="flash bad" role="alert" style={{ width: "100%" }}>
      <p>{similarNameMessage(similar)}</p>
      <button className="btn secondary tiny" type="button" onClick={() => onUseExisting(similar)}>Use {similar}</button>
      {canConfirm ? (
        <label className="tick">
          <input type="checkbox" name="confirmSimilar" value="1" checked={confirmed} onChange={(event) => onConfirm(event.target.checked)} />
          This is a different person or company
        </label>
      ) : (
        <p className="muted">Ask Admin if this is genuinely a different person or company.</p>
      )}
    </div>
  );
}

export function similarNameBlocksSave(value: string, existingNames: string[], canConfirm: boolean, confirmed: boolean): boolean {
  return Boolean(similarExistingName(value, existingNames)) && !(canConfirm && confirmed);
}
