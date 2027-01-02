"use client";

import { useState } from "react";

type PreviewRow = {
  rowNumber: number;
  assignedCode: string;
  displayName: string;
  category: string;
  fitsValue: string;
  partType: string;
  unit: string;
  amountKes: number | null;
  errors: string[];
  notes: string[];
  skip: boolean;
};

export function SparePartImport() {
  const [file, setFile] = useState<File | null>(null);
  const [amountMode, setAmountMode] = useState("COST");
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(mode: "preview" | "import") {
    if (!file) {
      setMessage("Choose an Excel file");
      return;
    }
    setBusy(true);
    setMessage("");
    const body = new FormData();
    body.set("file", file);
    body.set("amountMode", amountMode);
    body.set("mode", mode);
    const response = await fetch("/api/spares/parts-import", { method: "POST", body });
    const data = await response.json() as { error?: string; rows?: PreviewRow[]; imported?: number; skipped?: number; summary?: string; alreadyExists?: number };
    setBusy(false);
    if (!response.ok) {
      setMessage(data.error || "Could not read that Excel file");
      return;
    }
    if (mode === "preview") {
      setRows(data.rows || []);
      setMessage(`${(data.rows || []).filter((row) => !row.skip).length} rows ready to import`);
      return;
    }
    setMessage(`${data.summary || `Imported ${data.imported || 0} parts`}. Stock stays at 0 until Receive.`);
    setRows([]);
  }

  return (
    <div className="section spares-form">
      <p><a href="/api/spares/parts-import?template=1">Download Excel template</a></p>
      <label className="field">Excel file
        <input type="file" accept=".xlsx" onChange={(event) => setFile(event.target.files?.[0] || null)} />
      </label>
      <label className="field">Amount is
        <select value={amountMode} onChange={(event) => setAmountMode(event.target.value)}>
          <option value="COST">Buying cost</option>
          <option value="SELL">Selling price</option>
        </select>
      </label>
      <p className="muted">Imported parts start at 0 stock. Stock only comes in through Receive. Amount (KES) is optional. A blank amount creates the part with cost 0 and no selling price. Existing parts are skipped as already exists. Selling prices stay on Prices and Approvals.</p>
      <button className="btn" type="button" disabled={busy} onClick={() => send("preview")}>Preview</button>
      {message ? <p className={message.includes("new part") || message.includes("ready") ? "flash good" : "flash bad"}>{message}</p> : null}
      {rows.length ? (
        <>
        <div className="spare-desktop-table spare-import-table table-scroll">
          <table>
            <thead>
              <tr>
                <th>Row</th><th>Name</th><th>Code</th><th>Fits</th><th>Amount</th><th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.rowNumber}>
                  <td>{row.rowNumber}</td>
                  <td>{row.displayName || "—"}</td>
                  <td>{row.assignedCode || "—"}</td>
                  <td>{row.fitsValue}</td>
                  <td>{row.amountKes == null ? "—" : row.amountKes.toLocaleString("en-KE")}</td>
                  <td>
                    {row.errors.map((error) => <p key={error} className="flash bad">{error}</p>)}
                    {row.notes.map((note) => <p key={note} className="spares-repeat-warn">{note}</p>)}
                    {!row.errors.length && !row.notes.length ? <span className="muted">Ready</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="spare-mobile-cards">
          {rows.map((row) => (
            <article key={row.rowNumber} className="spare-mobile-card">
              <p>Row {row.rowNumber}</p>
              <p><b>{row.displayName || "—"}</b> {row.assignedCode || ""}</p>
              <p>Fits {row.fitsValue} · Amount {row.amountKes == null ? "—" : row.amountKes.toLocaleString("en-KE")}</p>
              {row.errors.map((error) => <p key={error} className="flash bad">{error}</p>)}
              {row.notes.map((note) => <p key={note} className="spares-repeat-warn">{note}</p>)}
              {!row.errors.length && !row.notes.length ? <p className="muted">Ready</p> : null}
            </article>
          ))}
        </div>
        </>
      ) : null}
      {rows.some((row) => !row.skip) ? (
        <button className="btn spares-big" type="button" disabled={busy} onClick={() => send("import")}>Import</button>
      ) : null}
    </div>
  );
}
