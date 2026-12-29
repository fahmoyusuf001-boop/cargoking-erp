"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { nairobiToday } from "@/lib/dates";
import { FuelSlipModal } from "@/components/fuel-slip";
import { fuelSlipFromRecord, resetFuelEntryForm, type FuelSlip } from "@/lib/fuel-slip";
import {
  DISCOUNT_REVIEW_ALERT,
  DISCOUNT_REVIEW_LOCK,
  EPRA_PRICE_EXPIRED,
  discountRateNote,
  discountedPumpPrice,
  fuelConsumptionAnalytics,
  fuelDailyTotals,
  fuelDateRangeError,
  fuelMonthLabel,
  fuelMonthSummary,
  fuelCargoLabel,
  fuelRangePreset,
  fuelTotal,
  groupFuelByCompany,
  searchFuelRecords,
  type FuelRangePreset,
  truckPlateKey,
  TRUCK_NOT_REGISTERED_NOTICE,
  ADMIN_RECORD_OVERRIDE,
  CONTAINER_NOT_IN_RECORDS,
  BL_NOT_IN_RECORDS,
  pendingTruckLockMessage,
  fuelLitresNote,
  parseAdditionalLitres,
  type EpraPriceRow,
  type FuelRecordView,
} from "@/lib/fuel-records";
import { discountNameKey } from "@/lib/transport";

type TruckChoice = { id: string; registration: string; owner: string; company: string; active: boolean; ready: boolean; allowPending?: boolean };
type ContainerHint = { number: string; blNumber: string; consignee: string };
type LooseBlHint = { blNumber: string; consignee: string };

type CompanyRate = { companyName: string; discountPerLitre: number };
type DiscountRow = { companyName: string; discountPerLitre: number; approvedBy: string; cycleStart: string; reviewStatus: string };

export function FuelRecords({
  records,
  companies,
  companyRates,
  discounts,
  discountReviewNeeded,
  discountReviewLocked,
  trucks,
  approvers,
  canRegister,
  price,
  priceActive,
  cycleStart,
  givenBy,
  canCreate,
  canManage,
  canSeeProfit,
  fuelOnly,
}: {
  records: FuelRecordView[];
  companies: string[];
  companyRates: CompanyRate[];
  discounts: DiscountRow[];
  discountReviewNeeded: boolean;
  discountReviewLocked: boolean;
  trucks: TruckChoice[];
  approvers: string[];
  canRegister: boolean;
  price: EpraPriceRow | null;
  priceActive: boolean;
  cycleStart: string;
  givenBy: string;
  canCreate: boolean;
  canManage: boolean;
  canSeeProfit: boolean;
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
    cargoType: "CONTAINERIZED",
    blNumber: "",
    loadNote: "",
    litres: "",
    approvedBy: "",
    givenBy,
    containerPending: "",
  });
  const [link, setLink] = useState({ blNumber: "", consignee: "", warning: "", missing: "" });
  const [confirmSecond, setConfirmSecond] = useState(false);
  const [confirmMissing, setConfirmMissing] = useState(false);
  const [editId, setEditId] = useState("");
  const [truckQuery, setTruckQuery] = useState("");
  const [truckOpen, setTruckOpen] = useState(false);
  const [containerOpen, setContainerOpen] = useState(false);
  const [containerHits, setContainerHits] = useState<ContainerHint[]>([]);
  const [blOpen, setBlOpen] = useState(false);
  const [blHits, setBlHits] = useState<LooseBlHint[]>([]);
  const lookupSeq = useRef(0);
  const [slip, setSlip] = useState<FuelSlip | null>(null);
  const [slipResetsForm, setSlipResetsForm] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [confirmRow, setConfirmRow] = useState<FuelRecordView | null>(null);
  const pendingCount = records.filter((row) => row.containerPending).length;
  const pendingLock = form.truckId ? records.find((row) => row.containerPending && (row.truckNumber.replace(/\s+/g, "").toUpperCase() === form.truckNumber.replace(/\s+/g, "").toUpperCase())) : null;
  const lockMessage = pendingLock ? pendingTruckLockMessage(form.truckNumber || pendingLock.truckNumber, pendingLock.fuelingDate, pendingLock.litres) : "";
  const loose = form.cargoType === "LOOSE";
  const activeTrucks = trucks.filter((truck) => truck.active);
  const truckMatches = activeTrucks.filter((truck) => !truckQuery.trim() || truckPlateKey(truck.registration).includes(truckPlateKey(truckQuery)));
  const pickedTruck = activeTrucks.find((truck) => truck.id === form.truckId && truck.ready) || null;
  const pendingFuel = form.containerPending === "1" && Boolean(pickedTruck?.allowPending);
  const pricePerLitre = price?.pricePerLitre || 0;
  const companyDiscount = companyRates.find((row) => discountNameKey(row.companyName) === discountNameKey(pickedTruck?.company || form.truckCompany))?.discountPerLitre || 0;
  const effectivePrice = discountedPumpPrice(pricePerLitre, companyDiscount);
  const litres = Number(form.litres) || 0;
  const shownPrice = editId ? (records.find((row) => row.id === editId)?.pricePerLitre || effectivePrice) : effectivePrice;
  const total = fuelTotal(litres, shownPrice);
  const searching = Boolean(query.trim());
  const visible = useMemo(() => searchFuelRecords(records, query, allMonths ? "all" : month), [records, month, allMonths, query]);
  const summary = fuelMonthSummary(visible);
  const analytics = canManage && !allMonths ? fuelConsumptionAnalytics(records, month) : null;
  const groups = groupFuelByCompany(visible);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function lookup(next = form) {
    const seq = ++lookupSeq.current;
    const params = next.cargoType === "LOOSE"
      ? new URLSearchParams({ cargo: "loose", bl: next.blNumber, truck: next.truckNumber, date: next.fuelingDate })
      : new URLSearchParams({ container: next.containerNumber, truck: next.truckNumber });
    const response = await fetch(`/api/fuel/lookup?${params}`, { headers: { accept: "application/json" } });
    if (!response.ok || seq !== lookupSeq.current) return;
    const body = await response.json() as { found?: boolean; blNumber?: string; consignee?: string; warning?: string | null; missing?: string; truckOwner?: string; truckCompany?: string };
    if (seq !== lookupSeq.current) return;
    const typed = next.cargoType === "LOOSE" ? next.blNumber.trim() : next.containerNumber.trim();
    const missing = typed && body.found === false ? (body.missing || (next.cargoType === "LOOSE" ? BL_NOT_IN_RECORDS : CONTAINER_NOT_IN_RECORDS)) : "";
    setLink({ blNumber: body.found === false ? "" : (body.blNumber || ""), consignee: body.found === false ? "" : (body.consignee || ""), warning: body.warning || "", missing });
    setConfirmSecond(false);
    setConfirmMissing(false);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setOk("");
    if (!priceActive) { setError(EPRA_PRICE_EXPIRED); return; }
    if (discountReviewLocked && !editId) { setError(DISCOUNT_REVIEW_LOCK); return; }
    if (!form.truckId) { setError(TRUCK_NOT_REGISTERED_NOTICE); return; }
    if (lockMessage) { setError(lockMessage); return; }
    if (!pendingFuel && link.missing && !(canManage && confirmMissing)) { setError(link.missing); return; }
    if (!pendingFuel && link.warning && !(canManage && confirmSecond)) { setError(link.warning); return; }
    setBusy(true);
    const response = await fetch("/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ ...form, containerPending: pendingFuel ? "1" : "", pricePerLitre: editId ? undefined : pricePerLitre, id: editId || undefined, adminOverride: canManage && (confirmSecond || confirmMissing) ? "1" : "" }),
    });
    const body = await response.json() as { error?: string; record?: FuelRecordView };
    setBusy(false);
    if (!response.ok) { setError(body.error || "Could not save"); return; }
    const updating = Boolean(editId);
    setOk(updating ? "Fuel record updated" : "Fuel record saved");
    setEditId("");
    if (!updating && body.record) {
      setSlip(fuelSlipFromRecord(body.record, body.record.createdByName || givenBy));
      setSlipResetsForm(true);
      return;
    }
    setForm((current) => resetFuelEntryForm(current, today));
    setTruckQuery("");
    setLink({ blNumber: "", consignee: "", warning: "", missing: "" });
    setConfirmMissing(false);
    router.refresh();
  }

  function confirmSlip() {
    setSlip(null);
    if (slipResetsForm) {
      setForm((current) => resetFuelEntryForm(current, today));
      setTruckQuery("");
      setLink({ blNumber: "", consignee: "", warning: "", missing: "" });
      setConfirmSecond(false);
      setConfirmMissing(false);
      setSlipResetsForm(false);
      router.refresh();
    }
  }

  function openSlip(row: FuelRecordView) {
    setSlip(fuelSlipFromRecord(row, row.createdByName || row.givenBy));
    setSlipResetsForm(false);
  }

  async function savePrice(confirmSame: boolean, priceValue: string, buyingPrice: string) {
    setError("");
    const payload = confirmSame ? { confirmSame: "1" } : { pricePerLitre: priceValue };
    const response = await fetch("/api/fuel/price", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(canSeeProfit ? { ...payload, buyingPricePerLitre: buyingPrice } : payload),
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
      cargoType: row.cargoType || "CONTAINERIZED",
      blNumber: row.blNumber,
      loadNote: row.loadNote || "",
      litres: String(row.litres),
      approvedBy: row.approvedBy,
      givenBy: row.givenBy,
      containerPending: "",
    });
    setLink({ blNumber: row.blNumber, consignee: row.consignee, warning: "", missing: "" });
    setConfirmMissing(false);
    lookup({
      fuelingDate: row.fuelingDate,
      truckId: trucks.find((truck) => truck.registration === row.truckNumber)?.id || "",
      truckNumber: row.truckNumber,
      truckOwner: row.truckOwner,
      truckCompany: row.truckCompany,
      containerNumber: row.containerNumber,
      cargoType: row.cargoType || "CONTAINERIZED",
      blNumber: row.blNumber,
      loadNote: row.loadNote || "",
      litres: String(row.litres),
      approvedBy: row.approvedBy,
      givenBy: row.givenBy,
      containerPending: "",
    });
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
        .fuel-daily-presets { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 12px; }
        .fuel-daily-presets .btn { min-height: 44px; }
        .fuel-daily-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
        .fuel-desk .fuel-daily-scroll table, .fuel-daily-scroll table { min-width: 0; width: 100%; }
        .fuel-daily-scroll tfoot td { font-weight: 750; background: #f3f8fd; }
        @media (max-width: 430px) {
          .fuel-head img { width: 52px; height: 52px; }
          .fuel-desk label.field input, .fuel-desk label.field select { min-height: 48px; font-size: 16px; }
          .fuel-daily-presets .btn { flex: 1 1 calc(50% - 8px); justify-content: center; }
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
      {priceActive && discountReviewLocked ? <p className="flash bad" role="alert">{DISCOUNT_REVIEW_LOCK}</p> : null}
      {canManage && discountReviewNeeded ? <p className="flash bad" role="alert">{DISCOUNT_REVIEW_ALERT}</p> : null}
      {canManage ? <AdminPrice price={price} cycleStart={cycleStart} active={priceActive} canSeeProfit={canSeeProfit} onSave={savePrice} /> : null}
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
              <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} disabled={searching} />
            </label>
            <label><input type="checkbox" checked={allMonths || searching} onChange={(event) => setAllMonths(event.target.checked)} disabled={searching} /> All Months</label>
          </form>
          <p className="muted">{searching ? "Search totals include every matching month." : allMonths ? "All months" : fuelMonthLabel(month)}</p>
          {analytics && !searching ? <FuelAnalytics analytics={analytics} canSeeProfit={canSeeProfit} /> : null}
          {canManage ? <DailyFuelTotals records={records} today={today} canSeeProfit={canSeeProfit} /> : null}
        </>
      ) : null}
      {canCreate ? (
        <form className={fuelOnly ? "fuel-form section" : "form-grid section"} onSubmit={submit}>
          <h2>{fuelOnly ? "Record Fuel" : "Record Fuel"}</h2>
          <fieldset className="field" style={{ gridColumn: "1 / -1" }}>
            <legend>Cargo Type</legend>
            <label><input type="radio" name="cargoType" checked={!loose} onChange={() => { lookupSeq.current += 1; set("cargoType", "CONTAINERIZED"); setLink({ blNumber: "", consignee: "", warning: "", missing: "" }); setConfirmMissing(false); }} /> Containerized</label>
            {" "}
            <label><input type="radio" name="cargoType" checked={loose} onChange={() => { lookupSeq.current += 1; set("cargoType", "LOOSE"); set("containerNumber", ""); setLink({ blNumber: "", consignee: "", warning: "", missing: "" }); setConfirmMissing(false); }} /> Loose Cargo</label>
          </fieldset>
          <label className="field">Fueling Date<input type="date" required value={form.fuelingDate} onChange={(event) => { set("fuelingDate", event.target.value); if (loose) lookup({ ...form, fuelingDate: event.target.value }); }} /></label>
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
                        setForm((current) => ({ ...current, truckId: truck.id, truckNumber: truck.registration, truckOwner: truck.owner, truckCompany: truck.company, containerPending: truck.allowPending ? current.containerPending : "" }));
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
          {lockMessage ? <p className="flash bad" role="alert">{lockMessage}</p> : null}
          {pickedTruck?.allowPending ? (
            <label className="field">
              <input type="checkbox" checked={form.containerPending === "1"} onChange={(event) => {
                const on = event.target.checked;
                setForm((current) => ({ ...current, containerPending: on ? "1" : "", containerNumber: on ? "" : current.containerNumber, blNumber: on ? "" : current.blNumber, loadNote: on ? "" : current.loadNote }));
                setLink({ blNumber: "", consignee: "", warning: "", missing: "" });
              }} /> Container / BL pending (confirm later)
            </label>
          ) : null}
          {pendingFuel ? <p className="muted">Container / BL can be confirmed later in Fuel Records. This truck stays locked until then.</p> : loose ? (
            <>
              <label className="field fuel-combo">BL Number
                <input required value={form.blNumber} autoCapitalize="characters" autoComplete="off" placeholder="Type Loose Cargo BL" onFocus={() => setBlOpen(true)} onChange={(event) => {
                  const value = event.target.value;
                  set("blNumber", value);
                  lookupSeq.current += 1;
                  setLink({ blNumber: "", consignee: "", warning: "", missing: "" });
                  setConfirmSecond(false);
                  setConfirmMissing(false);
                  setBlOpen(true);
                  if (value.trim().length >= 2) {
                    fetch(`/api/fuel/lookup?suggest=loose-bls&q=${encodeURIComponent(value)}`, { headers: { accept: "application/json" } })
                      .then((response) => response.json())
                      .then((body: { bls?: LooseBlHint[] }) => setBlHits(body.bls || []))
                      .catch(() => setBlHits([]));
                  } else setBlHits([]);
                  lookup({ ...form, blNumber: value });
                }} onBlur={() => { lookup(); setTimeout(() => setBlOpen(false), 150); }} />
                {blOpen && blHits.length ? (
                  <ul role="listbox">
                    {blHits.map((hit) => (
                      <li key={hit.blNumber}>
                        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
                          set("blNumber", hit.blNumber);
                          setBlOpen(false);
                          lookup({ ...form, blNumber: hit.blNumber });
                        }}>{hit.blNumber}{hit.consignee ? ` · ${hit.consignee}` : ""}</button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </label>
              <label className="field">Cargo / Load Description
                <input value={form.loadNote} maxLength={80} placeholder="Wideload, HRC coils, 28 tons" onChange={(event) => set("loadNote", event.target.value)} />
              </label>
            </>
          ) : pendingFuel ? null : (
          <label className="field fuel-combo">Container Number
            <input required value={form.containerNumber} autoCapitalize="characters" autoComplete="off" onFocus={() => setContainerOpen(true)} onChange={(event) => {
              const value = event.target.value;
              set("containerNumber", value);
              lookupSeq.current += 1;
              setLink({ blNumber: "", consignee: "", warning: "", missing: "" });
              setConfirmSecond(false);
              setConfirmMissing(false);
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
          )}
          {!pendingFuel && link.blNumber ? <p>BL {link.blNumber} · {link.consignee || "Consignee not named"}</p> : null}
          {!pendingFuel && link.missing ? <p className="flash bad" role="alert">{link.missing}</p> : null}
          {!pendingFuel && link.missing && canManage ? <label><input type="checkbox" checked={confirmMissing} onChange={(event) => setConfirmMissing(event.target.checked)} /> {ADMIN_RECORD_OVERRIDE}</label> : null}
          {!pendingFuel && link.warning ? <p className="flash bad" role="alert">{link.warning}</p> : null}
          {!pendingFuel && link.warning && canManage ? <label><input type="checkbox" checked={confirmSecond} onChange={(event) => setConfirmSecond(event.target.checked)} /> {loose ? "Admin override: allow this truck and Loose Cargo BL to be fueled again today" : "Admin override: allow this container to be fueled again"}</label> : null}
          <label className="field">Number of Litres<input required inputMode="decimal" value={form.litres} onChange={(event) => set("litres", event.target.value)} /></label>
          <label className="field">Price per Litre<input readOnly value={editId ? String(shownPrice) : priceActive ? String(shownPrice) : ""} /></label>
          {companyDiscount > 0 && priceActive ? <p className="warn">{discountRateNote(pricePerLitre, companyDiscount)}</p> : null}
          <label className="field">Total Cost<input readOnly value={litres ? total.toLocaleString("en-KE", { minimumFractionDigits: 2 }) : ""} /></label>
          <label className="field">Given By<input required readOnly={!canManage} value={form.givenBy} onChange={(event) => set("givenBy", event.target.value)} /></label>
          <label className="field">Approved By
            <input required list="fuel-approvers" value={form.approvedBy} onChange={(event) => set("approvedBy", event.target.value)} />
            <datalist id="fuel-approvers">{approvers.map((name) => <option key={name} value={name} />)}</datalist>
          </label>
          <button className={fuelOnly ? "btn fuel-submit" : "btn"} type="submit" disabled={((!priceActive || discountReviewLocked) && !editId) || busy || Boolean(lockMessage) || Boolean(!pendingFuel && link.missing && !(canManage && confirmMissing)) || Boolean(!pendingFuel && link.warning && !(canManage && confirmSecond))}>{editId ? "Save changes" : fuelOnly ? "Save fuel record" : "Save"}</button>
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
              {openCompany === group.company ? <FuelTable rows={group.rows} canManage={canManage} onDelete={remove} onEdit={startEdit} onSlip={openSlip} onConfirm={setConfirmRow} /> : null}
            </div>
          ))}
          {!groups.length ? <p className="muted">{searching ? "No fuel records match this search." : "No fuel records for this month."}</p> : null}
        </section>
      ) : null}
      <section className="section">
        <h2>{fuelOnly ? "Saved records" : "Fuel Records"}</h2>
        <button className={pendingOnly ? "btn" : "btn secondary"} type="button" onClick={() => setPendingOnly((current) => !current)}>Pending Container ({pendingCount})</button>
        {pendingOnly ? <p className="muted">Showing every open pending container fuel order, including earlier months.</p> : null}
        <form className="fuel-search" onSubmit={(event) => event.preventDefault()}>
          <label className="field">Search Fuel Records
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Container number, BL number, truck, or company" aria-label="Search Fuel Records" />
          </label>
          {searching ? <button className="btn secondary" type="button" onClick={() => setQuery("")}>Clear</button> : null}
        </form>
        {searching ? <p className="pill ink">Showing all months matching "{query.trim()}"</p> : null}
        {searching ? (
          <div className="fuel-summary">
            <div><span className="muted">Total Fuelings</span><b>{summary.fuelings}</b></div>
            <div><span className="muted">Total Litres</span><b>{summary.litres.toLocaleString("en-KE")}</b></div>
            <div><span className="muted">Total Spend (KES)</span><b>{summary.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</b></div>
          </div>
        ) : null}
        <FuelTable rows={pendingOnly ? searchFuelRecords(records.filter((row) => row.containerPending), query, "all") : fuelOnly && !searching ? records.slice(0, 8) : visible} canManage={canManage} onDelete={remove} onEdit={startEdit} onSlip={openSlip} onConfirm={setConfirmRow} compact={fuelOnly && !searching && !pendingOnly} />
      </section>
      {slip ? <FuelSlipModal slip={slip} onConfirm={confirmSlip} /> : null}
      {confirmRow ? <ConfirmContainerModal row={confirmRow} canManage={canManage} price={price} priceActive={priceActive} discountReviewLocked={discountReviewLocked} givenBy={givenBy} companyRates={companyRates} onClose={() => setConfirmRow(null)} onSaved={() => { setConfirmRow(null); router.refresh(); }} /> : null}
    </div>
  );
}

function profitNote(profit: number | null | undefined, margin: number | null | undefined, unpricedLitres = 0, incomplete = false): string {
  if (profit == null && unpricedLitres > 0) return ` ${unpricedLitres.toLocaleString("en-KE")} L have no buying price, so profit cannot be calculated.`;
  if (profit == null) return " Set the buying price to see profit.";
  const made = ` Estimated net profit KES ${profit.toLocaleString("en-KE")}. Avg net margin KES ${margin?.toLocaleString("en-KE")}/L.`;
  if (incomplete || unpricedLitres > 0) return `${made} ${unpricedLitres.toLocaleString("en-KE")} L have no buying price, so profit is incomplete.`;
  return made;
}

function FuelAnalytics({ analytics, canSeeProfit }: { analytics: ReturnType<typeof fuelConsumptionAnalytics>; canSeeProfit: boolean }) {
  return (
    <section className="section">
      <h2>Fuel consumption</h2>
      <p>
        {analytics.peakDay ? `Peak day ${analytics.peakDay.date.split("-").reverse().join("/")} · ${analytics.peakDay.litres.toLocaleString("en-KE")} L. ` : "No fuel recorded this month. "}
        Month daily average {analytics.dailyAverage.toLocaleString("en-KE")} L/day.
        {` Discounts given KES ${analytics.discountsGiven.toLocaleString("en-KE")}.`}
        {canSeeProfit ? profitNote(analytics.profit, analytics.margin, analytics.unpricedLitres, analytics.profitIncomplete) : ""}
      </p>
      <p className="muted">Top-up litres count on the day they were given.</p>
      <h3>Weekly breakdown</h3>
      <div className="table-scroll fuel-daily-scroll">
      <table>
        <thead><tr><th>Week</th><th>Fuelings</th><th>Total Litres</th><th>Avg Litres/Day</th><th>Total Spend (KES)</th><th>Discounts (KES)</th>{canSeeProfit ? <><th>Net Profit (KES)</th><th>Margin (KES/L)</th></> : null}<th></th></tr></thead>
        <tbody>
          {analytics.weeks.map((week) => (
            <tr key={week.week}>
              <td>{week.label}</td>
              <td>{week.fuelings}</td>
              <td>{week.litres.toLocaleString("en-KE")}</td>
              <td>{week.avgLitresPerDay.toLocaleString("en-KE")}</td>
              <td>{week.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
              <td>{week.discountsGiven.toLocaleString("en-KE")}</td>
              {canSeeProfit ? <><td>{week.profit == null ? "—" : week.profit.toLocaleString("en-KE")}{week.profitIncomplete ? " *" : ""}</td><td>{week.margin == null ? "—" : week.margin.toLocaleString("en-KE")}</td></> : null}
              <td style={{ minWidth: 120 }}>
                <div className="fuel-bar" aria-hidden="true"><span style={{ width: `${analytics.maxWeekLitres ? Math.round((week.litres / analytics.maxWeekLitres) * 100) : 0}%` }} /></div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <h3>By company</h3>
      <div className="table-scroll fuel-daily-scroll">
      <table>
        <thead><tr><th>Truck Company</th><th>Total Litres</th><th>Share</th><th>Fuelings</th><th>Total Spend (KES)</th><th>Discounts (KES)</th>{canSeeProfit ? <><th>Net Profit (KES)</th><th>Margin (KES/L)</th></> : null}<th>Weekly litres</th></tr></thead>
        <tbody>
          {analytics.companies.map((company) => (
            <tr key={company.company}>
              <td>{company.company}</td>
              <td>{company.litres.toLocaleString("en-KE")}</td>
              <td>{company.share}%</td>
              <td>{company.fuelings}</td>
              <td>{company.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
              <td>{company.discountsGiven.toLocaleString("en-KE")}</td>
              {canSeeProfit ? <><td>{company.profit == null ? "—" : company.profit.toLocaleString("en-KE")}{company.profitIncomplete ? " *" : ""}</td><td>{company.margin == null ? "—" : company.margin.toLocaleString("en-KE")}</td></> : null}
              <td>{company.weeks.map((week) => `W${week.week} ${week.litres}`).join(" · ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {!analytics.companies.length ? <p className="muted">No company fuel for this month.</p> : null}
    </section>
  );
}

function DailyFuelTotals({ records, today, canSeeProfit }: { records: FuelRecordView[]; today: string; canSeeProfit: boolean }) {
  const initial = fuelRangePreset("last-7", today);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [preset, setPreset] = useState<FuelRangePreset | "">("last-7");
  const rangeError = fuelDateRangeError(from, to);
  const report = useMemo(() => fuelDailyTotals(records, from, to, canSeeProfit), [records, from, to, canSeeProfit]);
  const presets: { id: FuelRangePreset; label: string }[] = [
    { id: "today", label: "Today" },
    { id: "yesterday", label: "Yesterday" },
    { id: "this-week", label: "This week (Mon–Sun)" },
    { id: "last-7", label: "Last 7 days" },
    { id: "this-month", label: "This month" },
  ];

  function applyPreset(id: FuelRangePreset) {
    const next = fuelRangePreset(id, today);
    setPreset(id);
    setFrom(next.from);
    setTo(next.to);
  }

  return (
    <section className="section">
      <h2>Daily fuel totals</h2>
      <p className="muted">Litres sold each day. Top-up fuel counts on the day it was given.</p>
      <form className="row" onSubmit={(event) => event.preventDefault()}>
        <label className="field">From
          <input type="date" value={from} onChange={(event) => { setPreset(""); setFrom(event.target.value); }} />
        </label>
        <label className="field">To
          <input type="date" value={to} onChange={(event) => { setPreset(""); setTo(event.target.value); }} />
        </label>
      </form>
      <div className="fuel-daily-presets">
        {presets.map((item) => (
          <button key={item.id} className={preset === item.id ? "btn" : "btn secondary"} type="button" onClick={() => applyPreset(item.id)}>{item.label}</button>
        ))}
      </div>
      {rangeError ? <p className="flash bad" role="alert">{rangeError}</p> : null}
      {!rangeError ? (
        <>
          <div className="fuel-summary">
            <div><span className="muted">Fuelings</span><b>{report.totals.fuelings}</b></div>
            <div><span className="muted">Total Litres</span><b>{report.totals.litres.toLocaleString("en-KE")}</b></div>
            <div><span className="muted">Total Value (KES)</span><b>{report.totals.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</b></div>
            {canSeeProfit ? <div><span className="muted">Fuel Profit (KES)</span><b>{report.totals.profit == null ? "—" : report.totals.profit.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</b></div> : null}
            {canSeeProfit ? <div><span className="muted">Margin (KES/L)</span><b>{report.totals.margin == null ? "—" : report.totals.margin.toLocaleString("en-KE")}</b></div> : null}
          </div>
          {canSeeProfit && (report.totals.profitIncomplete || (report.totals.unpricedLitres || 0) > 0) ? (
            <p className="flash bad" role="status">{(report.totals.unpricedLitres || 0).toLocaleString("en-KE")} L in this range have no buying price, so profit is incomplete.</p>
          ) : null}
          <div className="fuel-daily-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Fuelings</th>
                  <th>Total Litres</th>
                  <th>Total Value (KES)</th>
                  {canSeeProfit ? <th>Profit (KES)</th> : null}
                  {canSeeProfit ? <th>Margin (KES/L)</th> : null}
                </tr>
              </thead>
              <tbody>
                {report.days.map((day) => (
                  <tr key={day.date}>
                    <td>{day.label}</td>
                    <td>{day.fuelings}</td>
                    <td>{day.litres.toLocaleString("en-KE")}</td>
                    <td>{day.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
                    {canSeeProfit ? <td>{day.profit == null ? "—" : day.profit.toLocaleString("en-KE", { minimumFractionDigits: 2 })}{day.profitIncomplete ? " *" : ""}</td> : null}
                    {canSeeProfit ? <td>{day.margin == null ? "—" : day.margin.toLocaleString("en-KE")}</td> : null}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{report.totals.fuelings}</td>
                  <td>{report.totals.litres.toLocaleString("en-KE")}</td>
                  <td>{report.totals.spend.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
                  {canSeeProfit ? <td>{report.totals.profit == null ? "—" : report.totals.profit.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td> : null}
                  {canSeeProfit ? <td>{report.totals.margin == null ? "—" : report.totals.margin.toLocaleString("en-KE")}</td> : null}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}

function AdminPrice({ price, cycleStart, active, canSeeProfit, onSave }: { price: EpraPriceRow | null; cycleStart: string; active: boolean; canSeeProfit: boolean; onSave: (confirmSame: boolean, price: string, buyingPrice: string) => void }) {
  const [value, setValue] = useState(price ? String(price.pricePerLitre) : "");
  const [buying, setBuying] = useState(price?.buyingPricePerLitre ? String(price.buyingPricePerLitre) : "");
  return (
    <section className="section">
      <h2>EPRA pump price</h2>
      <p>Cycle started {cycleStart.split("-").reverse().join("/")}. {active ? "This cycle is confirmed." : "Confirm or update the price before new fuel can be recorded."}</p>
      <div className="row">
        <label className="field">Price per Litre (KES)<input value={value} onChange={(event) => setValue(event.target.value)} /></label>
        {canSeeProfit ? <label className="field">Buying Price per Litre (KES)<input value={buying} onChange={(event) => setBuying(event.target.value)} /></label> : null}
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
            {companies.map((company) => <option key={company} value={company}>{company.toUpperCase()}</option>)}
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
              <td>{row.companyName.toUpperCase()}</td>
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

function FuelTable({ rows, canManage, onDelete, onEdit, onSlip, onConfirm, compact = false }: { rows: FuelRecordView[]; canManage: boolean; onDelete: (id: string) => void; onEdit: (row: FuelRecordView) => void; onSlip: (row: FuelRecordView) => void; onConfirm: (row: FuelRecordView) => void; compact?: boolean }) {
  if (!rows.length) return <p className="muted">No fuel records yet.</p>;
  if (compact) {
    return (
      <div className="field-list">
        {rows.map((row) => (
          <article className="field-card" key={row.id}>
            <b>{row.truckNumber}</b>
            <span>{row.fuelingDate.split("-").reverse().join("/")} · {row.containerPending ? "PENDING CONTAINER" : fuelCargoLabel(row)}</span>
            <span>{row.litres} L · KES {row.totalCost.toLocaleString("en-KE")}{fuelLitresNote(row) ? ` · ${fuelLitresNote(row)}` : ""}</span>
            {row.containerPending ? <span className="pill ink">Pending Container</span> : null}
            <button className="btn secondary tiny" type="button" onClick={() => onSlip(row)}>Slip</button>
            {row.containerPending ? <button className="btn tiny" type="button" onClick={() => onConfirm(row)}>Confirm Container</button> : null}
          </article>
        ))}
      </div>
    );
  }
  return (
    <div className="table-scroll">
    <table>
      <thead><tr><th>Fueling Date</th><th>Cargo Type</th><th>Container / BL</th><th>Truck Number</th><th>Truck Company</th><th>Litres</th><th>EPRA Price/L</th><th>Company Discount</th><th>Effective Price/L</th><th>Total Spend</th><th>Linked Trip</th><th>Load Note</th><th>Given By</th><th>Approved By</th><th></th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>{row.fuelingDate.split("-").reverse().join("/")}</td>
            <td>{row.containerPending ? <span className="pill ink">Pending Container</span> : row.cargoType === "LOOSE" ? "Loose Cargo" : "Containerized"}</td>
            <td>{row.containerPending ? "PENDING CONTAINER" : row.cargoType === "LOOSE" ? (row.blNumber || "—") : `${row.containerNumber || "—"}${row.blNumber ? ` · ${row.blNumber}` : ""}`}</td>
            <td>{row.truckNumber}</td>
            <td>{row.truckCompany}</td>
            <td>{row.litres}{fuelLitresNote(row) ? <small style={{ display: "block" }}>{fuelLitresNote(row)}</small> : null}</td>
            <td>{row.basePumpPricePerLitre}</td>
            <td>{row.discountPerLitre ? `${row.discountPerLitre} KES/L` : "—"}</td>
            <td>{row.pricePerLitre}</td>
            <td>{row.totalCost.toLocaleString("en-KE")}</td>
            <td>{row.containerPending ? "Pending container" : row.tripStatus || "No trip yet"}</td>
            <td>{row.cargoType === "LOOSE" ? (row.loadNote || "—") : "—"}</td>
            <td>{row.givenBy}</td>
            <td>{row.approvedBy}</td>
            <td>
              <button className="btn secondary tiny" type="button" onClick={() => onSlip(row)}>Slip</button>
              {row.containerPending ? <button className="btn tiny" type="button" onClick={() => onConfirm(row)}>Confirm Container</button> : null}
              {canManage && !row.containerPending ? <> <button className="btn secondary tiny" type="button" onClick={() => onEdit(row)}>Edit</button> <button className="btn secondary tiny" type="button" onClick={() => onDelete(row.id)}>Delete</button></> : null}
              {canManage && row.containerPending ? <> <button className="btn secondary tiny" type="button" onClick={() => onDelete(row.id)}>Delete</button></> : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

function ConfirmContainerModal({ row, canManage, price, priceActive, discountReviewLocked, givenBy, companyRates, onClose, onSaved }: { row: FuelRecordView; canManage: boolean; price: EpraPriceRow | null; priceActive: boolean; discountReviewLocked: boolean; givenBy: string; companyRates: CompanyRate[]; onClose: () => void; onSaved: () => void }) {
  const [cargoType, setCargoType] = useState("CONTAINERIZED");
  const [containerNumber, setContainerNumber] = useState("");
  const [blNumber, setBlNumber] = useState("");
  const [loadNote, setLoadNote] = useState("");
  const [additionalLitres, setAdditionalLitres] = useState("0");
  const [approvedBy, setApprovedBy] = useState("");
  const [link, setLink] = useState({ blNumber: "", consignee: "", missing: "", warning: "" });
  const [override, setOverride] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const loose = cargoType === "LOOSE";
  const parsedAdditional = parseAdditionalLitres(additionalLitres);
  const discount = companyRates.find((rate) => discountNameKey(rate.companyName) === discountNameKey(row.truckCompany))?.discountPerLitre || 0;
  const activePrice = priceActive && price ? discountedPumpPrice(price.pricePerLitre, discount) : 0;
  const additionalCost = parsedAdditional && parsedAdditional > 0 ? fuelTotal(parsedAdditional, activePrice) : 0;
  const combinedLitres = Math.round((row.litres + (parsedAdditional || 0)) * 100) / 100;
  const combinedCost = Math.round((row.totalCost + additionalCost) * 100) / 100;
  const topUpBlocked = Boolean(parsedAdditional && parsedAdditional > 0 && (!priceActive || discountReviewLocked));
  const topUpLockMessage = !priceActive ? EPRA_PRICE_EXPIRED : DISCOUNT_REVIEW_LOCK;

  async function lookup() {
    const params = loose
      ? new URLSearchParams({ cargo: "loose", bl: blNumber, truck: row.truckNumber, date: row.fuelingDate })
      : new URLSearchParams({ container: containerNumber, truck: row.truckNumber });
    const response = await fetch(`/api/fuel/lookup?${params}`, { headers: { accept: "application/json" } });
    if (!response.ok) return;
    const body = await response.json() as { found?: boolean; blNumber?: string; consignee?: string; missing?: string; warning?: string | null };
    setLink({
      blNumber: body.found === false ? "" : (body.blNumber || ""),
      consignee: body.found === false ? "" : (body.consignee || ""),
      missing: body.found === false ? (body.missing || (loose ? BL_NOT_IN_RECORDS : CONTAINER_NOT_IN_RECORDS)) : "",
      warning: body.warning || "",
    });
    setOverride(false);
  }

  async function save() {
    setError("");
    if (link.missing && !(canManage && override)) { setError(link.missing); return; }
    if (link.warning && !(canManage && override)) { setError(link.warning); return; }
    if (parsedAdditional == null) { setError("Enter Additional Fuel (Litres) as 0 or a positive number."); return; }
    if (parsedAdditional > 0 && !approvedBy.trim()) { setError("Approved By is required when additional fuel is added."); return; }
    if (parsedAdditional > 0 && !priceActive) { setError(EPRA_PRICE_EXPIRED); return; }
    if (parsedAdditional > 0 && discountReviewLocked) { setError(DISCOUNT_REVIEW_LOCK); return; }
    setBusy(true);
    const response = await fetch("/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        intent: "confirm",
        id: row.id,
        cargoType,
        containerNumber,
        blNumber,
        loadNote,
        additionalLitres: String(parsedAdditional),
        additionalApprovedBy: approvedBy.trim(),
        adminOverride: canManage && override ? "1" : "",
      }),
    });
    const body = await response.json() as { error?: string };
    setBusy(false);
    if (!response.ok) { setError(body.error || "Could not confirm the container"); return; }
    onSaved();
  }

  return (
    <div className="modal-back" role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-container-title">
        <h2 id="confirm-container-title">Confirm Container</h2>
        <p>{row.truckNumber} · {row.fuelingDate.split("-").reverse().join("/")} · {row.litres} L · KES {row.totalCost.toLocaleString("en-KE")}</p>
        <fieldset className="field">
          <legend>Cargo Type</legend>
          <label><input type="radio" checked={!loose} onChange={() => { setCargoType("CONTAINERIZED"); setLink({ blNumber: "", consignee: "", missing: "", warning: "" }); }} /> Containerized</label>
          {" "}
          <label><input type="radio" checked={loose} onChange={() => { setCargoType("LOOSE"); setLink({ blNumber: "", consignee: "", missing: "", warning: "" }); }} /> Loose Cargo</label>
        </fieldset>
        {loose ? (
          <>
            <label className="field">BL Number<input value={blNumber} autoCapitalize="characters" onChange={(event) => setBlNumber(event.target.value)} onBlur={() => lookup()} /></label>
            <label className="field">Cargo / Load Description<input value={loadNote} maxLength={80} onChange={(event) => setLoadNote(event.target.value)} /></label>
          </>
        ) : (
          <label className="field">Container Number<input value={containerNumber} autoCapitalize="characters" onChange={(event) => setContainerNumber(event.target.value)} onBlur={() => lookup()} /></label>
        )}
        {link.blNumber ? <p>BL {link.blNumber} · {link.consignee || "Consignee not named"}</p> : null}
        {link.missing ? <p className="flash bad" role="alert">{link.missing}</p> : null}
        {link.warning ? <p className="flash bad" role="alert">{link.warning}</p> : null}
        {(link.missing || link.warning) && canManage ? <label><input type="checkbox" checked={override} onChange={(event) => setOverride(event.target.checked)} /> {link.missing ? ADMIN_RECORD_OVERRIDE : "Admin override: allow this fueling again"}</label> : null}
        <label className="field">Additional Fuel (Litres)<input inputMode="decimal" value={additionalLitres} onChange={(event) => setAdditionalLitres(event.target.value)} /></label>
        {parsedAdditional != null && parsedAdditional > 0 ? (
          <div className="fuel-summary">
            <div><span className="muted">Initial</span><b>{row.litres} L</b></div>
            <div><span className="muted">Additional</span><b>{parsedAdditional} L</b></div>
            <div><span className="muted">Total</span><b>{row.litres} L + {parsedAdditional} L = {combinedLitres} L</b></div>
            <div><span className="muted">Price per Litre</span><b>{priceActive ? `KES ${activePrice.toLocaleString("en-KE")}` : "Expired"}</b></div>
            <div><span className="muted">Total Cost</span><b>KES {combinedCost.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></div>
            <div><span className="muted">Given By</span><b>{givenBy}</b></div>
          </div>
        ) : null}
        {parsedAdditional != null && parsedAdditional > 0 ? <label className="field">Approved By<input value={approvedBy} onChange={(event) => setApprovedBy(event.target.value)} /></label> : null}
        {topUpBlocked ? <p className="flash bad" role="alert">{topUpLockMessage}</p> : null}
        {error ? <p className="flash bad">{error}</p> : null}
        <button className="btn" type="button" disabled={busy || topUpBlocked || Boolean((link.missing || link.warning) && !(canManage && override))} onClick={() => save()}>Confirm Container</button>
        <button className="btn secondary" type="button" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
