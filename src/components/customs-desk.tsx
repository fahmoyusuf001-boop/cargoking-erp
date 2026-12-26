"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { calcDuty, DEFAULT_DUTY_PARAMS, type DutyInputLine, type DutyParams } from "@/lib/duty/engine";
import { freightWarning } from "@/lib/duty/freight";
import { HsHint } from "@/components/hs-hint";
import { hsAdvice, looseDutyPreset, type LooseCargoKind } from "@/lib/duty/hs";
import { calcLoose, type LooseLine } from "@/lib/duty/loose";
import { crossCheckLines, type SheetLine } from "@/lib/duty/crosscheck";
import { STATEMENT_CLIENTS } from "@/lib/office";

type Job = { id: string; kind: string; clientKey: string; consignee: string; blNumber: string; updatedAt: string };

const emptyLine = (): DutyInputLine & { desc: string; hs: string; heightMm: string } => ({ desc: "", hs: "", qty: 0, gw: 0, cbm: 0, fob: 0, duty: 0.25, spec: 0, excRate: 0, heightMm: "" });

export function CustomsDesk({ jobs, admin }: { jobs: Job[]; admin: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"duty" | "loose" | "rates">("duty");
  const [client, setClient] = useState<string>(STATEMENT_CLIENTS[0]);
  const [consignee, setConsignee] = useState("");
  const [bl, setBl] = useState("");
  const [containers, setContainers] = useState("");
  const [fx, setFx] = useState("130");
  const [freight, setFreight] = useState("");
  const [lines, setLines] = useState([emptyLine()]);
  const [looseLines, setLooseLines] = useState<LooseLine[]>([{ desc: "", type: "Loose Package", units: 1, gw: 0, cbm: 0 }]);
  const [cargo, setCargo] = useState<LooseCargoKind>("other");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [check, setCheck] = useState<ReturnType<typeof crossCheckLines> | null>(null);
  const [jobId, setJobId] = useState("");

  const freightValue = freight.trim() === "" ? null : Number(freight);
  const warning = freightWarning(containers, freightValue);
  const params: DutyParams = { ...DEFAULT_DUTY_PARAMS, fx: Number(fx) || 130, freight: freightValue ?? 0 };
  const result = useMemo(() => (freightValue == null ? null : calcDuty(params, lines)), [freightValue, fx, freight, lines]);
  const loose = useMemo(() => calcLoose({ fx: Number(fx) || 130, lines: looseLines }), [fx, looseLines]);

  function setLine(index: number, patch: Partial<(typeof lines)[number]>) {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  async function save(kind: "DUTY" | "LOOSE") {
    setError("");
    const response = await fetch("/api/customs", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ id: jobId, kind, clientKey: client, consignee, blNumber: bl, payload: kind === "DUTY" ? { containers, fx, freight, lines } : { fx, lines: looseLines, cargo } }),
    });
    const body = await response.json() as { error?: string; id?: string };
    if (!response.ok) { setError(body.error || "Could not save"); return; }
    setJobId(body.id || "");
    setMessage("Calculation saved");
    router.refresh();
  }

  async function upload(url: string, file: File) {
    setError("");
    const data = new FormData();
    data.set("file", file);
    const response = await fetch(url, { method: "POST", body: data, headers: { accept: "application/json" } });
    return response.json() as Promise<{ error?: string; lines?: { desc: string; hs: string; qty: number; gw: number; cbm: number; fob: number }[]; fx?: number | null; note?: string; check?: ReturnType<typeof crossCheckLines> }>;
  }

  return (
    <>
      {message ? <p className="flash good">{message}</p> : null}
      {error ? <p className="flash bad">{error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Customs Desk</p>
          <h1>Duty Calculator</h1>
          <p>Freight is typed before any calculation. A container mismatch is flagged and never written over.</p>
        </div>
      </div>
      <div className="tabs">
        {([["duty", "Duty"], ["loose", "Loose cargo"], ["rates", "Current rates"]] as const).map(([key, label]) => (
          <button key={key} className={tab === key ? "tab on" : "tab"} type="button" onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === "duty" ? (
        <>
          <section className="section">
            <div className="form-grid">
              <label className="field">Client
                <select value={client} onChange={(event) => setClient(event.target.value)}>{STATEMENT_CLIENTS.map((item) => <option key={item}>{item}</option>)}</select>
              </label>
              <label className="field">Consignee<input value={consignee} onChange={(event) => setConsignee(event.target.value)} /></label>
              <label className="field">BL<input value={bl} onChange={(event) => setBl(event.target.value)} /></label>
              <label className="field">Containers<input value={containers} placeholder="2x40" onChange={(event) => setContainers(event.target.value)} /></label>
              <label className="field">USD-KES<input value={fx} onChange={(event) => setFx(event.target.value)} /></label>
              <label className="field">Freight USD<input value={freight} placeholder="Required" onChange={(event) => setFreight(event.target.value)} /></label>
            </div>
            {warning ? <p className="warn">{warning}</p> : <p className="muted">40ft defaults to USD 3,000 and 20ft to USD 2,000. That check never changes the freight you typed.</p>}
            <div className="row">
              <label className="btn secondary">Packing list<input type="file" accept=".xlsx,.xls" hidden onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const body = await upload("/api/customs/packing", file);
                if (body.error) setError(body.error);
                else if (body.lines) setLines(body.lines.map((line) => ({ ...emptyLine(), ...line, duty: 0.25 })));
              }} /></label>
              <label className="btn secondary">IDF PDF<input type="file" accept=".pdf" hidden onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const body = await upload("/api/customs/idf", file);
                if (body.error) setError(body.error);
                else {
                  if (body.fx) setFx(String(body.fx));
                  if (body.lines) setLines(body.lines.map((line) => ({ ...emptyLine(), ...line, duty: 0.25 })));
                  setMessage(body.note || "IDF read. Type the freight. The IDF does not set it.");
                }
              }} /></label>
              <label className="btn secondary">Cross Check ACD<input type="file" accept=".xlsx,.xls" hidden onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file || freightValue == null) { setError("Enter the freight before a cross check."); return; }
                const data = new FormData();
                data.set("file", file);
                data.set("fx", fx);
                data.set("freight", freight);
                const response = await fetch("/api/customs/crosscheck", { method: "POST", body: data, headers: { accept: "application/json" } });
                const body = await response.json() as { error?: string; check?: ReturnType<typeof crossCheckLines> };
                if (body.error) setError(body.error);
                else setCheck(body.check || null);
              }} /></label>
            </div>
          </section>
          <section className="section">
            <table>
              <thead><tr><th>Description</th><th>HS</th><th>Qty</th><th>GW</th><th>CBM</th><th>FOB</th><th>Duty %</th><th>USD/t</th><th>Height mm</th></tr></thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={index}>
                    <td><input value={line.desc} onChange={(event) => setLine(index, { desc: event.target.value })} /></td>
                    <td><input value={line.hs} onChange={(event) => setLine(index, { hs: event.target.value })} /></td>
                    <td><input value={String(line.qty || "")} onChange={(event) => setLine(index, { qty: Number(event.target.value) })} /></td>
                    <td><input value={String(line.gw || "")} onChange={(event) => setLine(index, { gw: Number(event.target.value) })} /></td>
                    <td><input value={String(line.cbm || "")} onChange={(event) => setLine(index, { cbm: Number(event.target.value) })} /></td>
                    <td><input value={String(line.fob || "")} onChange={(event) => setLine(index, { fob: Number(event.target.value) })} /></td>
                    <td>
                      <select value={String(Number(line.duty || 0) * 100)} onChange={(event) => setLine(index, { duty: Number(event.target.value) / 100 })}>
                        {["0", "10", "25", "35", "45"].map((item) => <option key={item} value={item}>{item}</option>)}
                      </select>
                    </td>
                    <td><input value={String(line.spec || "")} onChange={(event) => setLine(index, { spec: Number(event.target.value) })} /></td>
                    <td><input value={line.heightMm} onChange={(event) => setLine(index, { heightMm: event.target.value })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn secondary" type="button" onClick={() => setLines((current) => [...current, emptyLine()])}>Add line</button>
            {lines.map((line, index) => hsAdvice({ desc: line.desc, hs: line.hs, heightMm: line.heightMm.trim() === "" ? null : Number(line.heightMm) }).filter((note) => note.level !== "ok" || note.duty != null).map((note) => (
              <p key={`${index}-${note.text}`} className={note.level === "error" ? "flash bad" : "warn"}>{note.text}</p>
            )))}
            {lines.map((line, index) => (
              <HsHint
                key={`hs-hint-${index}`}
                desc={line.desc}
                hs={line.hs}
                dutyPct={Math.round(Number(line.duty || 0) * 100)}
                onUse={(suggested, dutyPct) => setLine(index, { hs: suggested, ...(dutyPct == null ? {} : { duty: dutyPct / 100 }) })}
              />
            ))}
          </section>
          <section className="section">
            <h2>Payment summary</h2>
            {result ? (
              <p><b>KES {result.totals.total.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b> · duty {result.totals.duty.toLocaleString("en-KE")} · VAT {result.totals.vat.toLocaleString("en-KE")} · IDF {result.totals.idf.toLocaleString("en-KE")}</p>
            ) : <p className="muted">Enter the freight to calculate.</p>}
            <div className="row">
              <button className="btn" type="button" disabled={freightValue == null} onClick={() => save("DUTY")}>Save</button>
              <button className="btn secondary" type="button" disabled={!jobId} onClick={() => { window.open(`/view?${new URLSearchParams({ src: `/api/customs/export?id=${jobId}&format=pdf` }).toString()}`, "_blank"); }}>Duty estimate PDF</button>
              <button className="btn secondary" type="button" disabled={!jobId} onClick={() => { window.open(`/api/customs/export?id=${jobId}&format=xlsx`, "_blank", "noopener"); }}>Excel</button>
            </div>
          </section>
          {check ? (
            <section className="section">
              <h2>Cross Check ACD</h2>
              <p>Sheet total KES {check.sheetTotal.toLocaleString("en-KE")} · Corrected total KES {check.correctedTotal.toLocaleString("en-KE")}. The uploaded sheet is not changed.</p>
              {check.lines.filter((line) => line.wrong).map((line) => <p key={line.desc} className="flash bad">{line.desc}: {line.note}</p>)}
            </section>
          ) : null}
        </>
      ) : null}
      {tab === "loose" ? (
        <section className="section">
          <label className="field">Cargo type
            <select value={cargo} onChange={(event) => setCargo(event.target.value as LooseCargoKind)}>
              <option value="other">Other</option>
              <option value="used-machinery">Used machinery</option>
              <option value="hrc">HRC</option>
              <option value="galvanised">Galvanised coils</option>
              <option value="billets">Billets</option>
            </select>
          </label>
          <p className="muted">{looseDutyPreset(cargo).note}</p>
          <p>Chargeable is the higher of tonnes and CBM. Wharfage is 8.3× and shore handling 9×, each plus VAT. Shipping is USD 150. Urgency is KES 350 × the factor, or KES 30,000 a unit for machinery. IDF + RDL stays on.</p>
          <table>
            <thead><tr><th>Description</th><th>Type</th><th>Units</th><th>GW kg</th><th>CBM</th></tr></thead>
            <tbody>
              {looseLines.map((line, index) => (
                <tr key={index}>
                  <td><input value={line.desc || ""} onChange={(event) => setLooseLines((current) => current.map((item, i) => i === index ? { ...item, desc: event.target.value } : item))} /></td>
                  <td>
                    <select value={line.type} onChange={(event) => setLooseLines((current) => current.map((item, i) => i === index ? { ...item, type: event.target.value as LooseLine["type"] } : item))}>
                      <option>Loose Package</option>
                      <option>Machinery</option>
                    </select>
                  </td>
                  <td><input value={String(line.units || "")} onChange={(event) => setLooseLines((current) => current.map((item, i) => i === index ? { ...item, units: Number(event.target.value) } : item))} /></td>
                  <td><input value={String(line.gw || "")} onChange={(event) => setLooseLines((current) => current.map((item, i) => i === index ? { ...item, gw: Number(event.target.value) } : item))} /></td>
                  <td><input value={String(line.cbm || "")} onChange={(event) => setLooseLines((current) => current.map((item, i) => i === index ? { ...item, cbm: Number(event.target.value) } : item))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p><b>KES {loose.grandKes.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></p>
          <button className="btn" type="button" onClick={() => save("LOOSE")}>Save loose cargo</button>
        </section>
      ) : null}
      {tab === "rates" ? (
        <section className="section">
          <h2>Current rates</h2>
          {admin ? <p>Admins can edit the rate list. Everyone else can only read it.</p> : <p>You can read today’s rates. Only an Admin or Super Admin can change them.</p>}
          <RatesEditor admin={admin} onSaved={(text) => setMessage(text)} onError={setError} />
        </section>
      ) : null}
      <section className="section">
        <h2>Saved calculations</h2>
        {jobs.length === 0 ? <p className="muted">None saved yet.</p> : (
          <table>
            <thead><tr><th>Client</th><th>Consignee</th><th>BL</th><th>Kind</th></tr></thead>
            <tbody>{jobs.map((job) => <tr key={job.id}><td>{job.clientKey}</td><td>{job.consignee}</td><td>{job.blNumber}</td><td>{job.kind}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function RatesEditor({ admin, onSaved, onError }: { admin: boolean; onSaved: (text: string) => void; onError: (text: string) => void }) {
  const [text, setText] = useState("");
  useEffect(() => {
    fetch("/api/customs/rates", { headers: { accept: "application/json" } }).then(async (response) => {
      const body = await response.json() as { entries?: unknown; error?: string };
      if (!response.ok) onError(body.error || "Could not load rates");
      else setText(JSON.stringify(body.entries, null, 1));
    }).catch(() => onError("Could not load rates"));
  }, []);
  return (
    <>
      <textarea value={text} readOnly={!admin} rows={12} onChange={(event) => setText(event.target.value)} />
      {admin ? <button className="btn" type="button" onClick={async () => {
        let entries: unknown;
        try { entries = JSON.parse(text); } catch { onError("The rate list is not valid JSON"); return; }
        const response = await fetch("/api/customs/rates", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ entries }) });
        const body = await response.json() as { error?: string };
        if (!response.ok) onError(body.error || "Could not save rates");
        else onSaved("Current rates saved");
      }}>Save current rates</button> : null}
    </>
  );
}
