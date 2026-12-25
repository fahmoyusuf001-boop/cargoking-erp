"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { nairobiToday } from "@/lib/dates";
import {
  EPRA_PRICE_EXPIRED,
  fuelMonthLabel,
  fuelMonthSummary,
  fuelTotal,
  groupFuelByCompany,
  normaliseTruckNumber,
  recordsInMonth,
  TRUCK_NOT_REGISTERED_NOTICE,
  type EpraPriceRow,
  type FuelRecordView,
} from "@/lib/fuel-records";

type TruckChoice = { id: string; registration: string; owner: string; company: string; active: boolean };

export function FuelRecords({
  records,
  companies,
  trucks,
  approvers,
  canRegister,
  price,
  priceActive,
  cycleStart,
  givenBy,
  canCreate,
  canManage,
  fuelOnly,
}: {
  records: FuelRecordView[];
  companies: string[];
  trucks: TruckChoice[];
  approvers: string[];
  canRegister: boolean;
  price: EpraPriceRow | null;
  priceActive: boolean;
  cycleStart: string;
  givenBy: string;
  canCreate: boolean;
  canManage: boolean;
  fuelOnly: boolean;
}) {
  const router = useRouter();
  const today = nairobiToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [allMonths, setAllMonths] = useState(false);
  const [query, setQuery] = useState("");
  const [openCompany, setOpenCompany] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    fuelingDate: today,
    registeredTruckId: "",
    truckNumber: "",
    truckOwner: "",
    truckCompany: "",
    containerNumber: "",
    litres: "",
    approvedBy: "",
    givenBy,
  });
  const [link, setLink] = useState({ blNumber: "", consignee: "", warning: "" });
  const [confirmSecond, setConfirmSecond] = useState(false);
  const [editId, setEditId] = useState("");
  const [truckQuery, setTruckQuery] = useState("");
  const activeTrucks = trucks.filter((truck) => truck.active);
  const truckMatches = activeTrucks.filter((truck) => !truckQuery.trim() || truck.registration.includes(normaliseTruckNumber(truckQuery)) || truck.registration.toLowerCase().includes(truckQuery.trim().toLowerCase()));
  const pickedTruck = activeTrucks.find((truck) => truck.id === form.registeredTruckId) || null;
  const pricePerLitre = price?.pricePerLitre || 0;
  const litres = Number(form.litres) || 0;
  const total = fuelTotal(litres, pricePerLitre);
  const visible = useMemo(() => {
    const scoped = recordsInMonth(records, allMonths ? "all" : month);
    const q = query.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter((row) => [row.truckNumber, row.truckOwner, row.truckCompany, row.containerNumber, row.blNumber, row.consignee, row.approvedBy, row.givenBy].join(" ").toLowerCase().includes(q));
  }, [records, month, allMonths, query]);
  const summary = fuelMonthSummary(visible);
  const groups = groupFuelByCompany(visible);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function lookup(next = form) {
    const params = new URLSearchParams({ container: next.containerNumber, truck: next.truckNumber });
    const response = await fetch(`/api/fuel/lookup?${params}`, { headers: { accept: "application/json" } });
    if (!response.ok) return;
    const body = await response.json() as { blNumber?: string; consignee?: string; warning?: string | null; truckOwner?: string; truckCompany?: string };
    setLink({ blNumber: body.blNumber || "", consignee: body.consignee || "", warning: body.warning || "" });
    setConfirmSecond(false);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setOk("");
    if (!priceActive) { setError(EPRA_PRICE_EXPIRED); return; }
    if (!form.registeredTruckId) { setError(TRUCK_NOT_REGISTERED_NOTICE); return; }
    if (link.warning && !confirmSecond) { setError(link.warning); return; }
    setBusy(true);
    const response = await fetch("/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ ...form, pricePerLitre: editId ? undefined : pricePerLitre, id: editId || undefined }),
    });
    const body = await response.json() as { error?: string };
    setBusy(false);
    if (!response.ok) { setError(body.error || "Could not save"); return; }
    setOk(editId ? "Fuel record updated" : "Fuel record saved");
    setEditId("");
    setForm((current) => ({ ...current, truckNumber: "", truckOwner: "", containerNumber: "", litres: "", approvedBy: "" }));
    setLink({ blNumber: "", consignee: "", warning: "" });
    router.refresh();
  }

  async function savePrice(confirmSame: boolean, priceValue: string) {
    setError("");
    const response = await fetch("/api/fuel/price", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(confirmSame ? { confirmSame: "1" } : { pricePerLitre: priceValue }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) { setError(body.error || "Could not save the price"); return; }
    setOk("EPRA price saved for this cycle");
    router.refresh();
  }

  async function addCompany(name: string) {
    const response = await fetch("/api/fuel/company", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ name }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) { setError(body.error || "Could not save the company"); return; }
    router.refresh();
  }

  function startEdit(row: FuelRecordView) {
    setEditId(row.id);
    setForm({
      fuelingDate: row.fuelingDate,
      registeredTruckId: trucks.find((truck) => truck.registration === row.truckNumber)?.id || "",
      truckNumber: row.truckNumber,
      truckOwner: row.truckOwner,
      truckCompany: row.truckCompany,
      containerNumber: row.containerNumber,
      litres: String(row.litres),
      approvedBy: row.approvedBy,
      givenBy: row.givenBy,
    });
    setLink({ blNumber: row.blNumber, consignee: row.consignee, warning: "" });
  }

  async function remove(id: string) {
    if (!confirm("Delete this fuel record?")) return;
    const response = await fetch("/api/fuel", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ intent: "delete", id }) });
    if (!response.ok) {
      const body = await response.json() as { error?: string };
      setError(body.error || "Could not delete");
      return;
    }
    router.refresh();
  }

  return (
    <div className={fuelOnly ? "fuel-phone" : "fuel-desk"}>
      <style>{`
        .fuel-head { display: flex; align-items: center; gap: 12px; }
        .fuel-head img { width: 64px; height: 64px; object-fit: contain; }
        .fuel-phone { max-width: 430px; margin: 0 auto; }
        .fuel-phone label.field { font-size: 16px; gap: 6px; }
        .fuel-phone label.field input, .fuel-phone label.field select { min-height: 52px; font-size: 18px; width: 100%; }
        .fuel-phone .fuel-submit { width: 100%; min-height: 56px; font-size: 20px; margin-top: 8px; }
        .fuel-phone .fuel-form { display: flex; flex-direction: column; gap: 12px; }
        .fuel-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
        .fuel-summary div { background: white; border: 1px solid var(--line); border-radius: 12px; padding: 10px; }
        @media (max-width: 430px) {
          .fuel-head img { width: 52px; height: 52px; }
          .fuel-desk label.field input, .fuel-desk label.field select { min-height: 48px; font-size: 16px; }
        }
      `}</style>
      {error ? <p className="flash bad">{error}</p> : null}
      {ok ? <p className="flash good">{ok}</p> : null}
      <div className="page-head">
        <div className="fuel-head">
          <img src="/ayg-energy-logo.png" alt="AYG Energy" />
          <div>
            <p className="label">Transport</p>
            <h1>AYG Energy · Fuel Records</h1>
            {!fuelOnly ? <p>Record fuel given to a truck. Price per litre follows the EPRA cycle that starts on the 15th.</p> : <p>Fill every box, then tap Save.</p>}
          </div>
        </div>
      </div>
      {!priceActive ? <p className="flash bad">{EPRA_PRICE_EXPIRED}</p> : null}
      {canManage ? <AdminPrice price={price} cycleStart={cycleStart} active={priceActive} onSave={savePrice} onCompany={addCompany} /> : null}
      {canRegister ? <TruckRegistry trucks={trucks} companies={companies} canEdit={canManage} onSaved={() => router.refresh()} onError={setError} /> : null}
      {!fuelOnly ? (
        <>
          <div className="fuel-summary">
            <div><span className="muted">Total Fuelings</span><b>{summary.fuelings}</b></div>
            <div><span className="muted">Total Litres</span><b>{summary.litres.toLocaleString("en-KE")}</b></div>
            <div><span className="muted">Total Spend (KES)</span><b>{summary.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</b></div>
            <div><span className="muted">Active EPRA Price/L</span><b>{priceActive && price ? `KES ${price.pricePerLitre.toLocaleString("en-KE")}` : "Expired"}</b></div>
          </div>
          <form className="row" onSubmit={(event) => event.preventDefault()}>
            <label className="field">Month
              <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
            </label>
            <label className="field">Search
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Truck, container, company" />
            </label>
            <label><input type="checkbox" checked={allMonths} onChange={(event) => setAllMonths(event.target.checked)} /> All Months</label>
          </form>
          <p className="muted">{allMonths ? "All months" : fuelMonthLabel(month)}</p>
        </>
      ) : null}
      {canCreate ? (
        <form className={fuelOnly ? "fuel-form section" : "form-grid section"} onSubmit={submit}>
          <h2>{fuelOnly ? "Record Fuel" : "Record Fuel"}</h2>
          <label className="field">Fueling Date<input type="date" required value={form.fuelingDate} onChange={(event) => set("fuelingDate", event.target.value)} /></label>
          <label className="field">Truck Number
            <input value={truckQuery} onChange={(event) => { setTruckQuery(event.target.value); setForm((current) => ({ ...current, registeredTruckId: "", truckNumber: "", truckOwner: "", truckCompany: "" })); }} placeholder="Search registered truck" />
          </label>
          <label className="field">Registered truck
            <select required value={form.registeredTruckId} onChange={(event) => {
              const truck = activeTrucks.find((item) => item.id === event.target.value);
              setTruckQuery(truck?.registration || "");
              setForm((current) => ({ ...current, registeredTruckId: truck?.id || "", truckNumber: truck?.registration || "", truckOwner: truck?.owner || "", truckCompany: truck?.company || "" }));
            }}>
              <option value="">Choose a registered truck</option>
              {truckMatches.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}</option>)}
            </select>
          </label>
          {truckQuery.trim() && !truckMatches.length ? <p className="flash bad">{TRUCK_NOT_REGISTERED_NOTICE}</p> : null}
          <label className="field">Truck Owner<input readOnly value={pickedTruck?.owner || form.truckOwner} /></label>
          <label className="field">Truck Company<input readOnly value={pickedTruck?.company || form.truckCompany} /></label>
          <label className="field">Container Number<input required value={form.containerNumber} onChange={(event) => set("containerNumber", event.target.value)} onBlur={() => lookup()} /></label>
          {link.blNumber ? <p>BL {link.blNumber} · {link.consignee || "Consignee not named"}</p> : null}
          {link.warning ? <p className="warn">{link.warning}</p> : null}
          {link.warning ? <label><input type="checkbox" checked={confirmSecond} onChange={(event) => setConfirmSecond(event.target.checked)} /> This is a second issue or top-up</label> : null}
          <label className="field">Number of Litres<input required inputMode="decimal" value={form.litres} onChange={(event) => set("litres", event.target.value)} /></label>
          <label className="field">Price per Litre<input readOnly value={editId ? String(records.find((row) => row.id === editId)?.pricePerLitre || pricePerLitre) : priceActive ? String(pricePerLitre) : ""} /></label>
          <label className="field">Total Cost<input readOnly value={litres ? fuelTotal(litres, editId ? (records.find((row) => row.id === editId)?.pricePerLitre || pricePerLitre) : pricePerLitre).toLocaleString("en-KE", { minimumFractionDigits: 2 }) : ""} /></label>
          <label className="field">Given By<input required readOnly={!canManage} value={form.givenBy} onChange={(event) => set("givenBy", event.target.value)} /></label>
          <label className="field">Approved By
            <input required list="fuel-approvers" value={form.approvedBy} onChange={(event) => set("approvedBy", event.target.value)} />
            <datalist id="fuel-approvers">{approvers.map((name) => <option key={name} value={name} />)}</datalist>
          </label>
          <button className={fuelOnly ? "btn fuel-submit" : "btn"} type="submit" disabled={(!priceActive && !editId) || busy}>{editId ? "Save changes" : fuelOnly ? "Save fuel record" : "Save"}</button>
        </form>
      ) : null}
      {!fuelOnly ? (
        <section className="section">
          <h2>By Truck Company</h2>
          {groups.map((group) => (
            <div key={group.company}>
              <button className="btn secondary" type="button" onClick={() => setOpenCompany(openCompany === group.company ? "" : group.company)}>
                {group.company} · {group.fuelings} fuelings · {group.litres} L · KES {group.spend.toLocaleString("en-KE")}
              </button>
              {openCompany === group.company ? <FuelTable rows={group.rows} canManage={canManage} onDelete={remove} onEdit={startEdit} /> : null}
            </div>
          ))}
          {!groups.length ? <p className="muted">No fuel records for this month.</p> : null}
        </section>
      ) : null}
      <section className="section">
        <h2>{fuelOnly ? "Saved records" : "Fuel Records"}</h2>
        <FuelTable rows={fuelOnly ? records.slice(0, 8) : visible} canManage={canManage} onDelete={remove} onEdit={startEdit} compact={fuelOnly} />
      </section>
    </div>
  );
}

function TruckRegistry({ trucks, companies, canEdit, onSaved, onError }: { trucks: TruckChoice[]; companies: string[]; canEdit: boolean; onSaved: () => void; onError: (message: string) => void }) {
  const [truckNumber, setTruckNumber] = useState("");
  const [truckOwner, setTruckOwner] = useState("");
  const [truckCompany, setTruckCompany] = useState(companies[0] || "");
  const [editingId, setEditingId] = useState("");
  async function save(id?: string, active = true) {
    const response = await fetch("/api/fuel/truck", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ id: id || editingId || undefined, truckNumber, truckOwner, truckCompany, active: active ? "1" : "0" }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) { onError(body.error || "Could not save the truck"); return; }
    setTruckNumber("");
    setTruckOwner("");
    setEditingId("");
    onSaved();
  }
  return (
    <section className="section">
      <h2>Registered trucks</h2>
      <p>Every truck must be registered before fuel can be given. Pump attendants pick from this list only.</p>
      <div className="row">
        <label className="field">Truck Number<input value={truckNumber} onChange={(event) => setTruckNumber(event.target.value)} placeholder="KDD 281R" /></label>
        <label className="field">Truck Owner<input value={truckOwner} onChange={(event) => setTruckOwner(event.target.value)} /></label>
        <label className="field">Truck Company
          <select value={truckCompany} onChange={(event) => setTruckCompany(event.target.value)}>
            {companies.map((company) => <option key={company}>{company}</option>)}
          </select>
        </label>
        <button className="btn" type="button" onClick={() => save()}>{editingId ? "Save truck" : "Register truck"}</button>
      </div>
      <table>
        <thead><tr><th>Truck Number</th><th>Truck Owner</th><th>Truck Company</th><th>Status</th>{canEdit ? <th></th> : null}</tr></thead>
        <tbody>
          {trucks.map((truck) => (
            <tr key={truck.id}>
              <td>{truck.registration}</td>
              <td>{truck.owner}</td>
              <td>{truck.company}</td>
              <td>{truck.active ? "Active" : "Inactive"}</td>
              {canEdit ? <td><button className="btn secondary tiny" type="button" onClick={() => { setEditingId(truck.id); setTruckNumber(truck.registration); setTruckOwner(truck.owner); setTruckCompany(truck.company); }}>Edit</button> <button className="btn secondary tiny" type="button" onClick={async () => {
                const response = await fetch("/api/fuel/truck", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ id: truck.id, truckNumber: truck.registration, truckOwner: truck.owner, truckCompany: truck.company, active: truck.active ? "0" : "1" }) });
                if (!response.ok) { const body = await response.json() as { error?: string }; onError(body.error || "Could not update the truck"); return; }
                onSaved();
              }}>{truck.active ? "Deactivate" : "Activate"}</button></td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function AdminPrice({ price, cycleStart, active, onSave, onCompany }: { price: EpraPriceRow | null; cycleStart: string; active: boolean; onSave: (confirmSame: boolean, price: string) => void; onCompany: (name: string) => void }) {
  const [value, setValue] = useState(price ? String(price.pricePerLitre) : "");
  const [company, setCompany] = useState("");
  return (
    <section className="section">
      <h2>EPRA pump price</h2>
      <p>Cycle started {cycleStart.split("-").reverse().join("/")}. {active ? "This cycle is confirmed." : "Confirm or update the price before new fuel can be recorded."}</p>
      <div className="row">
        <label className="field">Price per Litre (KES)<input value={value} onChange={(event) => setValue(event.target.value)} /></label>
        <button className="btn" type="button" onClick={() => onSave(false, value)}>Save price</button>
        <button className="btn secondary" type="button" onClick={() => onSave(true, value)} disabled={!price}>Confirm same price for this cycle</button>
      </div>
      <div className="row">
        <label className="field">Add truck company<input value={company} onChange={(event) => setCompany(event.target.value)} /></label>
        <button className="btn secondary" type="button" onClick={() => { onCompany(company); setCompany(""); }}>Add company</button>
      </div>
    </section>
  );
}

function FuelTable({ rows, canManage, onDelete, onEdit, compact = false }: { rows: FuelRecordView[]; canManage: boolean; onDelete: (id: string) => void; onEdit: (row: FuelRecordView) => void; compact?: boolean }) {
  if (!rows.length) return <p className="muted">No fuel records yet.</p>;
  if (compact) {
    return (
      <div className="field-list">
        {rows.map((row) => (
          <article className="field-card" key={row.id}>
            <b>{row.truckNumber}</b>
            <span>{row.fuelingDate.split("-").reverse().join("/")} · {row.containerNumber}</span>
            <span>{row.litres} L · KES {row.totalCost.toLocaleString("en-KE")}</span>
          </article>
        ))}
      </div>
    );
  }
  return (
    <table>
      <thead><tr><th>Fueling Date</th><th>Truck Number</th><th>Truck Owner</th><th>Truck Company</th><th>Container Number</th><th>Litres</th><th>Price/L</th><th>Total Cost</th><th>Given By</th><th>Approved By</th>{canManage ? <th></th> : null}</tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>{row.fuelingDate.split("-").reverse().join("/")}</td>
            <td>{row.truckNumber}</td>
            <td>{row.truckOwner}</td>
            <td>{row.truckCompany}</td>
            <td>{row.containerNumber}{row.blNumber ? ` · ${row.blNumber}` : ""}{row.consignee ? ` · ${row.consignee}` : ""}</td>
            <td>{row.litres}</td>
            <td>{row.pricePerLitre}</td>
            <td>{row.totalCost.toLocaleString("en-KE")}</td>
            <td>{row.givenBy}</td>
            <td>{row.approvedBy}</td>
            {canManage ? <td><button className="btn secondary tiny" type="button" onClick={() => onEdit(row)}>Edit</button> <button className="btn secondary tiny" type="button" onClick={() => onDelete(row.id)}>Delete</button></td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
