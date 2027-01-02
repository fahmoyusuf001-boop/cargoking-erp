"use client";

import { useState } from "react";

type PartOption = { id: string; code: string; name: string; category: string; fits: string; unit: string };

type Line = {
  description: string;
  qty: number;
  unit: string;
  rateKes: number;
  valueKes: number;
  qtyRateOk: boolean;
  confidence: "exact" | "likely" | "new";
  partId: string | null;
  code: string;
  name: string;
  category: string;
  fits: string;
  skip: boolean;
  hint: string;
  proposedCode: string;
  proposedName: string;
  proposedCategory: string;
  proposedFits: string;
};

export function SpareInvoiceUpload({ canConfirm }: { canConfirm: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [supplier, setSupplier] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [parts, setParts] = useState<PartOption[]>([]);
  const [message, setMessage] = useState("");
  const [totalNote, setTotalNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function preview() {
    if (!file) {
      setMessage("Choose a supplier invoice");
      return;
    }
    setBusy(true);
    const body = new FormData();
    body.set("file", file);
    const response = await fetch("/api/spares/invoice", { method: "POST", body });
    const data = await response.json() as { error?: string; supplier?: string; lines?: Line[]; parts?: PartOption[]; lineTotal?: number; totalKes?: number | null; totalOk?: boolean };
    setBusy(false);
    if (!response.ok) {
      setMessage(data.error || "Could not read that supplier invoice");
      setLines([]);
      return;
    }
    setSupplier(data.supplier || "");
    setLines(data.lines || []);
    setParts(data.parts || []);
    setTotalNote(data.totalOk ? `Line values add up to KES ${(data.lineTotal || 0).toLocaleString("en-KE")}.` : `Line values KES ${(data.lineTotal || 0).toLocaleString("en-KE")} do not match invoice total KES ${(data.totalKes || 0).toLocaleString("en-KE")}.`);
    setMessage(`${(data.lines || []).length} lines ready to review. Nothing is saved until Confirm.`);
  }

  function update(index: number, patch: Partial<Line>) {
    setLines((current) => current.map((line, i) => i === index ? { ...line, ...patch } : line));
  }

  function chooseMatch(index: number, partId: string) {
    const line = lines[index];
    if (!partId) {
      update(index, {
        partId: null,
        confidence: "new",
        code: line.proposedCode,
        name: line.proposedName,
        category: line.proposedCategory,
        fits: line.proposedFits,
        hint: "New part",
      });
      return;
    }
    const part = parts.find((item) => item.id === partId);
    if (!part) return;
    update(index, {
      partId: part.id,
      confidence: line.partId === part.id ? line.confidence : "likely",
      code: part.code,
      name: part.name,
      category: part.category,
      fits: part.fits,
      unit: part.unit || line.unit,
      hint: "Matched existing part",
    });
  }

  async function confirm() {
    setBusy(true);
    const response = await fetch("/api/spares/invoice", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ supplier, lines }),
    });
    const data = await response.json() as { error?: string; id?: string };
    setBusy(false);
    if (!response.ok) {
      setMessage(data.error || "Could not confirm that invoice");
      return;
    }
    setMessage(`Draft purchase order ${data.id} is ready for Receive.`);
    setLines([]);
  }

  function fields(line: Line, index: number) {
    return (
      <>
        <label className="field">Match
          <select value={line.partId || ""} onChange={(event) => chooseMatch(index, event.target.value)}>
            <option value="">New part</option>
            {parts.map((part) => <option key={part.id} value={part.id}>{part.code} {part.name}</option>)}
          </select>
        </label>
        <label className="field">Code
          <input value={line.code} onChange={(event) => update(index, { code: event.target.value })} />
        </label>
        <label className="field">Name
          <input value={line.name} onChange={(event) => update(index, { name: event.target.value })} />
        </label>
        <label className="field">Category
          <input value={line.category} onChange={(event) => update(index, { category: event.target.value })} />
        </label>
        <label className="field">Fits
          <input value={line.fits} onChange={(event) => update(index, { fits: event.target.value })} />
        </label>
        <label className="field">Unit
          <input value={line.unit} onChange={(event) => update(index, { unit: event.target.value })} />
        </label>
        <label className="own-fleet-check"><input type="checkbox" checked={line.skip} onChange={(event) => update(index, { skip: event.target.checked })} /> Skip this line</label>
      </>
    );
  }

  return (
    <div className="section spares-form">
      <label className="field">Supplier invoice
        <input type="file" accept=".pdf,.xlsx,.xls,.csv,.txt,image/*" onChange={(event) => setFile(event.target.files?.[0] || null)} />
      </label>
      <p className="muted">Text PDF, Excel, CSV, or a photo. Nothing is saved until Confirm. No selling prices are set.</p>
      <button className="btn" type="button" disabled={busy} onClick={() => preview()}>Read invoice</button>
      {message ? <p className={message.includes("ready") || message.includes("Draft") ? "flash good" : "flash bad"}>{message}</p> : null}
      {totalNote ? <p className={totalNote.includes("do not match") ? "flash bad" : "muted"}>{totalNote}</p> : null}
      {lines.length ? (
        <>
          <label className="field">Supplier
            <input value={supplier} onChange={(event) => setSupplier(event.target.value)} />
          </label>
          <div className="spare-desktop-table table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Invoice line</th>
                  <th>Confidence</th>
                  <th>Match and proposed part</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={`${line.description}-${index}`}>
                    <td>
                      <b>{line.description}</b>
                      <p>Qty {line.qty} · Rate KES {line.rateKes.toLocaleString("en-KE")} · Value KES {line.valueKes.toLocaleString("en-KE")}</p>
                      {line.qtyRateOk ? null : <p className="flash bad">qty × rate does not match value</p>}
                      <p className="muted">{line.hint}</p>
                    </td>
                    <td>{line.confidence}</td>
                    <td>{fields(line, index)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="spare-mobile-cards">
            {lines.map((line, index) => (
              <article key={`${line.description}-${index}`} className="spare-mobile-card">
                <p><b>{line.description}</b> · {line.confidence}</p>
                <p>Qty {line.qty} · Rate KES {line.rateKes.toLocaleString("en-KE")} · Value KES {line.valueKes.toLocaleString("en-KE")}{line.qtyRateOk ? "" : " · qty × rate does not match value"}</p>
                <p className="muted">{line.hint}</p>
                {fields(line, index)}
              </article>
            ))}
          </div>
          {canConfirm ? <button className="btn spares-big" type="button" disabled={busy} onClick={() => confirm()}>Confirm</button> : <p className="muted">A receiving clerk can upload. Only the Spares manager or an admin can Confirm.</p>}
        </>
      ) : null}
    </div>
  );
}
