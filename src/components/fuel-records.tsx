"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { nairobiToday } from "@/lib/dates";
import {
  DISCOUNT_REVIEW_ALERT,
  EPRA_PRICE_EXPIRED,
  discountRateNote,
  discountedPumpPrice,
  fuelConsumptionAnalytics,
  fuelMonthLabel,
  fuelMonthSummary,
  fuelTotal,
  groupFuelByCompany,
  recordsInMonth,
  truckPlateKey,
  TRUCK_NOT_REGISTERED_NOTICE,
  type EpraPriceRow,
  type FuelRecordView,
} from "@/lib/fuel-records";

type TruckChoice = { id: string; registration: string; owner: string; company: string; active: boolean; ready: boolean };
type ContainerHint = { number: string; blNumber: string; consignee: string };

type CompanyRate = { companyName: string; discountPerLitre: number };
type DiscountRow = { companyName: string; discountPerLitre: number; approvedBy: string; cycleStart: string; reviewStatus: string };

export function FuelRecords({
  records,
  companies,
  companyRates,
  discounts,
  discountReviewNeeded,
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
  companyRates: CompanyRate[];
  discounts: DiscountRow[];
  discountReviewNeeded: boolean;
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
    truckId: "",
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
  const [truckOpen, setTruckOpen] = useState(false);
  const [containerOpen, setContainerOpen] = useState(false);
  const [containerHits, setContainerHits] = useState<ContainerHint[]>([]);
  const activeTrucks = trucks.filter((truck) => truck.active);
  const truckMatches = activeTrucks.filter((truck) => !truckQuery.trim() || truckPlateKey(truck.registration).includes(truckPlateKey(truckQuery)));
  const pickedTruck = activeTrucks.find((truck) => truck.id === form.truckId && truck.ready) || null;
  const pricePerLitre = price?.pricePerLitre || 0;
  const companyDiscount = companyRates.find((row) => row.companyName === (pickedTruck?.company || form.truckCompany))?.discountPerLitre || 0;
  const effectivePrice = discountedPumpPrice(pricePerLitre, companyDiscount);
  const litres = Number(form.litres) || 0;
  const shownPrice = editId ? (records.find((row) => row.id === editId)?.pricePerLitre || effectivePrice) : effectivePrice;
  const total = fuelTotal(litres, shownPrice);
  const visible = useMemo(() => {
    const scoped = recordsInMonth(records, allMonths ? "all" : month);
    const q = query.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter((row) => [row.truckNumber, row.truckOwner, row.truckCompany, row.containerNumber, row.blNumber, row.consignee, row.approvedBy, row.givenBy].join(" ").toLowerCase().includes(q));
  }, [records, month, allMonths, query]);
  const summary = fuelMonthSummary(visible);
  const analytics = canManage && !allMonths ? fuelConsumptionAnalytics(records, month) : null;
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
    if (!form.truckId) { setError(TRUCK_NOT_REGISTERED_NOTICE); return; }
    if (link.warning && !(canManage && confirmSecond)) { setError(link.warning); return; }
    setBusy(true);
    const response = await fetch("/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ ...form, pricePerLitre: editId ? undefined : pricePerLitre, id: editId || undefined, adminOverride: canManage && confirmSecond ? "1" : "" }),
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

  async function savePrice(confirmSame: boolean, priceValue: string, buyingPrice: string) {
    setError("");
    const response = await fetch("/api/fuel/price", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(confirmSame ? { confirmSame: "1", buyingPricePerLitre: buyingPrice } : { pricePerLitre: priceValue, buyingPricePerLitre: buyingPrice }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) { setError(body.error || "Could not save the price"); return; }
    setOk("EPRA price saved for this cycle");
    router.refresh();
  }

  function startEdit(row: FuelRecordView) {
    setEditId(row.id);
    setForm({
      fuelingDate: row.fuelingDate,
      truckId: trucks.find((truck) => truck.registration === row.truckNumber)?.id || "",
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
        .fuel-summary div { display: flex; flex-direction: column; gap: 8px; background: white; border: 1px solid var(--line); border-radius: 12px; padding: 10px; }
        .fuel-summary span, .fuel-summary b { display: block; }
        .fuel-bar { height: 10px; background: #e6eef5; border-radius: 999px; overflow: hidden; margin-top: 6px; }
        .fuel-bar span { display: block; height: 100%; background: #0b3a67; }
        .fuel-combo { position: relative; grid-column: 1 / -1; }
        .fuel-combo ul { list-style: none; margin: 4px 0 0; padding: 0; border: 1px solid var(--line); border-radius: 10px; background: white; max-height: 240px; overflow: auto; }
        .fuel-combo li button, .fuel-combo li span { display: block; width: 100%; text-align: left; min-height: 48px; padding: 10px 12px; border: 0; background: white; font: inherit; }
        .fuel-combo li button:hover, .fuel-combo li button:focus { background: #eef4fa; }
        .fuel-combo li span { color: #8a3b12; }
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
      {canManage && discountReviewNeeded ? <p className="flash bad" role="alert">{DISCOUNT_REVIEW_ALERT}</p> : null}
      {canManage ? <AdminPrice price={price} cycleStart={cycleStart} active={priceActive} onSave={savePrice} /> : null}
      {canManage ? <CompanyDiscounts companies={companies} discounts={discounts} reviewNeeded={discountReviewNeeded} onSaved={() => router.refresh()} onError={setError} /> : null}
      {canRegister ? <p className="muted"><Link href="/transport">Manage trucks in Register new truck</Link></p> : null}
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
          {analytics ? <FuelAnalytics analytics={analytics} /> : null}
        </>
      ) : null}
      {canCreate ? (
        <form className={fuelOnly ? "fuel-form section" : "form-grid section"} onSubmit={submit}>
          <h2>{fuelOnly ? "Record Fuel" : "Record Fuel"}</h2>
          <label className="field">Fueling Date<input type="date" required value={form.fuelingDate} onChange={(event) => set("fuelingDate", event.target.value)} /></label>
          <label className="field fuel-combo">Truck Number
            <input required value={truckQuery} autoCapitalize="characters" autoComplete="off" placeholder="Type truck number" onFocus={() => setTruckOpen(true)} onChange={(event) => {
              setTruckQuery(event.target.value);
              setTruckOpen(true);
              setForm((current) => ({ ...current, truckId: "", truckNumber: "", truckOwner: "", truckCompany: "" }));
            }} />
            {truckOpen && truckQuery.trim() ? (
              <ul role="listbox">
                {truckMatches.map((truck) => (
                  <li key={truck.id}>
                    {truck.ready ? (
                      <button type="button" onClick={() => {
                        setTruckQuery(truck.registration);
                        setTruckOpen(false);
                        setForm((current) => ({ ...current, truckId: truck.id, truckNumber: truck.registration, truckOwner: truck.owner, truckCompany: truck.company }));
                      }}>{truck.registration} · {truck.owner} · {truck.company}</button>
                    ) : (
                      <span>{truck.registration} is missing Owner/Company — complete it in Register new truck before fueling.</span>
                    )}
                  </li>
                ))}
                {!truckMatches.length ? <li><span>{TRUCK_NOT_REGISTERED_NOTICE}</span></li> : null}
              </ul>
            ) : null}
          </label>
          <label className="field">Truck Owner<input readOnly value={pickedTruck?.owner || form.truckOwner} /></label>
          <label className="field">Truck Company<input readOnly value={pickedTruck?.company || form.truckCompany} /></label>
          <label className="field fuel-combo">Container Number
            <input required value={form.containerNumber} autoCapitalize="characters" autoComplete="off" onFocus={() => setContainerOpen(true)} onChange={(event) => {
              const value = event.target.value;
              set("containerNumber", value);
              setLink({ blNumber: "", consignee: "", warning: "" });
              setConfirmSecond(false);
              if (value.replace(/[\s-]+/g, "").length >= 4) lookup({ ...form, containerNumber: value });
              setContainerOpen(true);
              const needle = value.replace(/[\s-]+/g, "").toUpperCase();
              if (needle.length < 2) { setContainerHits([]); return; }
              fetch(`/api/fuel/lookup?suggest=containers&q=${encodeURIComponent(value)}`, { headers: { accept: "application/json" } })
                .then((response) => response.json())
                .then((body: { containers?: ContainerHint[] }) => setContainerHits(body.containers || []))
                .catch(() => setContainerHits([]));
            }} onBlur={() => { lookup(); setTimeout(() => setContainerOpen(false), 150); }} />
            {containerOpen && containerHits.length ? (
              <ul role="listbox">
                {containerHits.map((hit) => (
                  <li key={hit.number}>
                    <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
                      set("containerNumber", hit.number);
                      setContainerOpen(false);
                      lookup({ ...form, containerNumber: hit.number });
                    }}>{hit.number} · {hit.blNumber}{hit.consignee ? ` · ${hit.consignee}` : ""}</button>
                  </li>
                ))}
              </ul>
            ) : null}
          </label>
          {link.blNumber ? <p>BL {link.blNumber} · {link.consignee || "Consignee not named"}</p> : null}
          {link.warning ? <p className="flash bad" role="alert">{link.warning}</p> : null}
          {link.warning && canManage ? <label><input type="checkbox" checked={confirmSecond} onChange={(event) => setConfirmSecond(event.target.checked)} /> Admin override: allow this container to be fueled again</label> : null}
          <label className="field">Number of Litres<input required inputMode="decimal" value={form.litres} onChange={(event) => set("litres", event.target.value)} /></label>
          <label className="field">Price per Litre<input readOnly value={editId ? String(shownPrice) : priceActive ? String(shownPrice) : ""} /></label>
          {companyDiscount > 0 && priceActive ? <p className="warn">{discountRateNote(pricePerLitre, companyDiscount)}</p> : null}
          <label className="field">Total Cost<input readOnly value={litres ? total.toLocaleString("en-KE", { minimumFractionDigits: 2 }) : ""} /></label>
          <label className="field">Given By<input required readOnly={!canManage} value={form.givenBy} onChange={(event) => set("givenBy", event.target.value)} /></label>
          <label className="field">Approved By
            <input required list="fuel-approvers" value={form.approvedBy} onChange={(event) => set("approvedBy", event.target.value)} />
            <datalist id="fuel-approvers">{approvers.map((name) => <option key={name} value={name} />)}</datalist>
          </label>
          <button className={fuelOnly ? "btn fuel-submit" : "btn"} type="submit" disabled={(!priceActive && !editId) || busy || Boolean(link.warning && !(canManage && confirmSecond))}>{editId ? "Save changes" : fuelOnly ? "Save fuel record" : "Save"}</button>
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

function FuelAnalytics({ analytics }: { analytics: ReturnType<typeof fuelConsumptionAnalytics> }) {
  return (
    <section className="section">
      <h2>Fuel consumption</h2>
      <p>
        {analytics.peakDay ? `Peak day ${analytics.peakDay.date.split("-").reverse().join("/")} · ${analytics.peakDay.litres.toLocaleString("en-KE")} L. ` : "No fuel recorded this month. "}
        Month daily average {analytics.dailyAverage.toLocaleString("en-KE")} L/day.
        {analytics.profit != null ? ` Discounts given KES ${analytics.discountsGiven.toLocaleString("en-KE")}. Estimated net profit KES ${analytics.profit.toLocaleString("en-KE")}. Avg net margin KES ${analytics.margin?.toLocaleString("en-KE")}/L.` : " Set the buying price to see profit."}
      </p>
      <h3>Weekly breakdown</h3>
      <table>
        <thead><tr><th>Week</th><th>Fuelings</th><th>Total Litres</th><th>Avg Litres/Day</th><th>Total Spend (KES)</th><th>Discounts (KES)</th><th>Net Profit (KES)</th><th>Margin (KES/L)</th><th></th></tr></thead>
        <tbody>
          {analytics.weeks.map((week) => (
            <tr key={week.week}>
              <td>{week.label}</td>
              <td>{week.fuelings}</td>
              <td>{week.litres.toLocaleString("en-KE")}</td>
              <td>{week.avgLitresPerDay.toLocaleString("en-KE")}</td>
              <td>{week.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
              <td>{week.discountsGiven.toLocaleString("en-KE")}</td>
              <td>{week.profit == null ? "—" : week.profit.toLocaleString("en-KE")}</td>
              <td>{week.margin == null ? "—" : week.margin.toLocaleString("en-KE")}</td>
              <td style={{ minWidth: 120 }}>
                <div className="fuel-bar" aria-hidden="true"><span style={{ width: `${analytics.maxWeekLitres ? Math.round((week.litres / analytics.maxWeekLitres) * 100) : 0}%` }} /></div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>By company</h3>
      <table>
        <thead><tr><th>Truck Company</th><th>Total Litres</th><th>Share</th><th>Fuelings</th><th>Total Spend (KES)</th><th>Discounts (KES)</th><th>Net Profit (KES)</th><th>Margin (KES/L)</th><th>Weekly litres</th></tr></thead>
        <tbody>
          {analytics.companies.map((company) => (
            <tr key={company.company}>
              <td>{company.company}</td>
              <td>{company.litres.toLocaleString("en-KE")}</td>
              <td>{company.share}%</td>
              <td>{company.fuelings}</td>
              <td>{company.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
              <td>{company.discountsGiven.toLocaleString("en-KE")}</td>
              <td>{company.profit == null ? "—" : company.profit.toLocaleString("en-KE")}</td>
              <td>{company.margin == null ? "—" : company.margin.toLocaleString("en-KE")}</td>
              <td>{company.weeks.map((week) => `W${week.week} ${week.litres}`).join(" · ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!analytics.companies.length ? <p className="muted">No company fuel for this month.</p> : null}
    </section>
  );
}

function AdminPrice({ price, cycleStart, active, onSave }: { price: EpraPriceRow | null; cycleStart: string; active: boolean; onSave: (confirmSame: boolean, price: string, buyingPrice: string) => void }) {
  const [value, setValue] = useState(price ? String(price.pricePerLitre) : "");
  const [buying, setBuying] = useState(price?.buyingPricePerLitre ? String(price.buyingPricePerLitre) : "");
  return (
    <section className="section">
      <h2>EPRA pump price</h2>
      <p>Cycle started {cycleStart.split("-").reverse().join("/")}. {active ? "This cycle is confirmed." : "Confirm or update the price before new fuel can be recorded."}</p>
      <div className="row">
        <label className="field">Price per Litre (KES)<input value={value} onChange={(event) => setValue(event.target.value)} /></label>
        <label className="field">Buying Price per Litre (KES)<input value={buying} onChange={(event) => setBuying(event.target.value)} /></label>
        <button className="btn" type="button" onClick={() => onSave(false, value, buying)}>Save price</button>
        <button className="btn secondary" type="button" onClick={() => onSave(true, value, buying)} disabled={!price}>Confirm same price for this cycle</button>
      </div>
    </section>
  );
}

function CompanyDiscounts({ companies, discounts, reviewNeeded, onSaved, onError }: { companies: string[]; discounts: DiscountRow[]; reviewNeeded: boolean; onSaved: () => void; onError: (message: string) => void }) {
  const [companyName, setCompanyName] = useState(companies[0] || "");
  const [discount, setDiscount] = useState("0");
  const [approvedBy, setApprovedBy] = useState("");
  async function approve() {
    const response = await fetch("/api/fuel/discount", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ companyName, discountPerLitre: discount, approvedBy }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) { onError(body.error || "Could not approve the discount"); return; }
    setApprovedBy("");
    onSaved();
  }
  return (
    <section className="section">
      <h2>Company discounts {reviewNeeded ? <span className="pill red">Needs review for new EPRA cycle</span> : null}</h2>
      <div className="row">
        <label className="field">Truck Company
          <select value={companyName} onChange={(event) => setCompanyName(event.target.value)}>
            {companies.map((company) => <option key={company}>{company}</option>)}
          </select>
        </label>
        <label className="field">Discount per Litre (KES)
          <select value={discount} onChange={(event) => setDiscount(event.target.value)}>
            <option value="0">0 / No discount</option>
            {[1, 2, 3, 4, 5, 6].map((value) => <option key={value} value={String(value)}>{value}</option>)}
          </select>
        </label>
        <label className="field">Approver Name<input value={approvedBy} onChange={(event) => setApprovedBy(event.target.value)} /></label>
        <button className="btn" type="button" onClick={() => approve()}>Approve</button>
      </div>
      <table>
        <thead><tr><th>Truck Company</th><th>Discount</th><th>Approver</th><th>Cycle</th><th>Status</th></tr></thead>
        <tbody>
          {discounts.map((row) => (
            <tr key={`${row.cycleStart}-${row.companyName}`}>
              <td>{row.companyName}</td>
              <td>{row.discountPerLitre ? `${row.discountPerLitre} KES/L` : "No discount"}</td>
              <td>{row.approvedBy}</td>
              <td>{row.cycleStart.split("-").reverse().join("/")}</td>
              <td>{row.reviewStatus === "NEEDS_REVIEW" ? "Needs review for new EPRA cycle" : row.reviewStatus === "REMOVED" ? "No discount" : "Approved"}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
