"use strict";
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
let job = null, last = null, status = {}, calcTimer = null, calcSeq = 0, imp = null;
const PCT = new Set(["duty", "exc_rate", "eip"]);
const f2 = v => (v === undefined || v === null || isNaN(v)) ? "" : Number(v).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const f3 = v => Number(v || 0).toLocaleString("en-US", {minimumFractionDigits: 3, maximumFractionDigits: 3});
const pctShow = v => (v === "" || v === null || v === undefined) ? "" : +(Number(v) * 100).toFixed(6);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
// "3,000" / "3 000" / "35%" / "1,5" (decimal comma) / "USD 1,400.50" -> number; blank/garbage -> 0
function parseNum(v) {
  let t = String(v ?? "").replace(/[\s\u00a0]/g, "").replace(/%|kes|usd|ksh/gi, "");
  if (!t) return 0;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");          // 3,000 / 1,234,567.89
  else if (/^-?\d+,\d{1,2}$/.test(t)) t = t.replace(",", ".");                    // 1,5 (decimal comma)
  else t = t.replace(/,/g, "");
  const n = parseFloat(t);
  return isFinite(n) ? n : 0;
}
const TEXT_KEYS = new Set(["desc", "hs", "basis", "fob_mode"]);
// ---------- optional Excel-style formulas (v1.2.5): only a value that starts with "=" is a formula; plain numbers work as before.
// The server evaluates them safely (dutycalc/formula.py) and returns the values; the formula text is kept in the job.
const FX_TIP = "Type a number – or, optionally, a formula starting with = e.g. =0.7*GW  =400*SQM  =3.6*QTY  =FOB*1.1  =35%. " +
  "Names (this line): QTY, GW (Gross Weight, KG), TONNES, CBM (VOL), SQM, FOB, FREIGHT, CV, CV_KES, FX.";
const NUMF = "#grid input.num[data-k], [data-p], [data-h=container_count]";
const isF = v => typeof v === "string" && v.trim().startsWith("=");
let fErrs = {};
function fKey(el) { return el.dataset.p ? "param::" + el.dataset.p : el.dataset.h ? "header::" + el.dataset.h : "line:" + el.dataset.i + ":" + el.dataset.k; }
function fVal(el) {
  if (el.dataset.p) return job.params[el.dataset.p];
  if (el.dataset.h) return job.header[el.dataset.h];
  const l = job.lines[+el.dataset.i]; return l ? l[el.dataset.k] : "";
}
function fIsPct(el) { return el.dataset.p ? !!el.dataset.pct : PCT.has(el.dataset.k); }
function showComputed(el) {
  const err = fErrs[fKey(el)];
  if (err) { el.value = el.dataset.formula; return; }       // a broken formula is shown as typed (red), never as 0
  if (el.dataset.rf !== undefined && el.dataset.rf !== el.dataset.formula) { el.value = "…"; return; }   // just typed: result is on its way
  const v = fVal(el);
  el.value = (v === "" || v === null || v === undefined) ? "" : fIsPct(el) ? pctShow(v) : +Number(v).toFixed(6);
}
function markFormula(el) {
  const f = el.dataset.formula, err = f !== undefined && fErrs[fKey(el)];
  el.classList.toggle("fx", f !== undefined); el.classList.toggle("fx-err", !!err);
  el.title = f !== undefined ? "Formula: " + f + (err ? "  –  ERROR: " + err : "  (click to edit)") : FX_TIP;
}
function setFormula(el, f) {
  if (isF(f)) { if (el.dataset.formula !== f && el.dataset.rf === undefined) el.dataset.rf = ""; el.dataset.formula = f; }
  else { delete el.dataset.formula; delete el.dataset.rf; }
  markFormula(el);
}
document.addEventListener("input", e => { const t = e.target; if (t.matches && t.matches(NUMF)) setFormula(t, t.value); }, true);
document.addEventListener("focusin", e => {
  const t = e.target; if (!(t.matches && t.matches(NUMF))) return;
  if (t.dataset.formula !== undefined) t.value = t.dataset.formula;
  else if (t.value === "0") { t.select(); t._keepSel = true; }   // typing replaces a blank 0 (no "01200" / "0=3.6*QTY")
}, true);
document.addEventListener("mouseup", e => { const t = e.target; if (t._keepSel) { t._keepSel = false; if (t.value === "0") { e.preventDefault(); t.select(); } } }, true);
// a leftover blank 0 in front of a formula ("0=3.6*QTY") is dropped
document.addEventListener("input", e => { const t = e.target; if (t.matches && t.matches(NUMF) && /^\s*0+\s*=/.test(t.value)) { t.value = t.value.replace(/^\s*0+\s*/, ""); setFormula(t, t.value); } }, true);

// ---- Excel-style point-and-click: while a formula ends in an operator, "(" or "=", clicking a cell inserts its reference
const REF_NAME = {qty: "QTY", gw: "GW", cbm: "CBM", sqm: "SQM", fob: "FOB", fob_rate: "FOB", freight: "FREIGHT", cv_usd: "CV", cv_kes: "CV_KES", tonnes: "TONNES"};
const REF_COL = {QTY: "D", GW: "E", CBM: "F", FOB: "G", FREIGHT: "H", CV: "I", CV_KES: "J", TONNES: "K"};
const FIRST_ROW = 13;
function refTarget(node) {
  const td = node.closest && node.closest("#grid td"); if (!td) return null;
  const inp = td.querySelector("input.num[data-k]");
  if (inp) return {el: td, i: +inp.dataset.i, k: inp.dataset.k};
  const m = /^(freight|cv_usd|cv_kes|tonnes)(\d+)$/.exec(td.id || ""); return m ? {el: td, i: +m[2], k: m[1]} : null;
}
function clearRefMarks() { $$(".fx-ref").forEach(x => x.classList.remove("fx-ref")); }
function pointing(t) {
  if (!(t && t.matches && t.matches(NUMF)) || !isF(t.value)) return false;
  const before = t.value.slice(0, t.selectionStart ?? t.value.length).replace(/\s+$/, "");
  return /[=+\-*\/(]$/.test(before) || (t._ref && t._ref.end === t.selectionStart);
}
document.addEventListener("mousedown", e => {
  const t = document.activeElement;
  if (!pointing(t) || e.target === t || (e.target.closest && e.target.closest("td") === t.closest("td"))) return;
  const r = refTarget(e.target);
  if (!r && !(e.target.matches && e.target.matches("[data-p=fx]"))) return;
  let ref;
  if (!r) ref = "FX";
  else {
    const name = REF_NAME[r.k]; if (!name) { e.preventDefault(); toast("Only Qty, GW, Vol, SQM, FOB, Freight share, CV, CV (KES), Tonnes and FX can be used in a formula"); return; }
    if (t.dataset.p || t.dataset.h) { e.preventDefault(); toast("Parameters can only use FX"); return; }
    const same = String(r.i) === t.dataset.i;
    if (!same && !REF_COL[name]) { e.preventDefault(); toast("SQM can only be used from the same line"); return; }
    ref = same ? name : REF_COL[name] + (FIRST_ROW + r.i);
  }
  e.preventDefault();                                   // keep focus (and the caret) in the formula cell
  let a = t.selectionStart ?? t.value.length, b = t.selectionEnd ?? a;
  if (t._ref && t._ref.end === a && a === b) a = t._ref.start;      // clicking another cell replaces the reference just inserted
  t.value = t.value.slice(0, a) + ref + t.value.slice(b);
  t.setSelectionRange(a + ref.length, a + ref.length);
  t._ref = {start: a, end: a + ref.length};
  clearRefMarks(); if (r) r.el.classList.add("fx-ref"); else e.target.classList.add("fx-ref");
  t.dispatchEvent(new Event("input", {bubbles: true}));
}, true);
document.addEventListener("keydown", e => { const t = e.target; if (t._ref && e.key !== "Enter") t._ref = null; }, true);
document.addEventListener("focusout", e => { if (e.target._ref !== undefined) e.target._ref = null; clearRefMarks(); }, true);
// Enter commits the cell (number or formula), recalculates at once and moves down like Excel (Shift+Enter: up).
// Uses keydown on the cell itself, so it never depends on a change event (select/datalist next to the box cannot swallow it).
function commitCell(t) { setFormula(t, t.value); readDom(); scheduleCalc(0); }
function cellAfter(t, back) {
  if (t.dataset.i !== undefined && t.closest("#grid")) {
    const i = +t.dataset.i, k = t.dataset.k;
    const n = $(`#grid input[data-i="${i + (back ? -1 : 1)}"][data-k="${k}"]`);
    if (n) return n;
    const row = $$(`#grid tr[data-row="${i}"] input.num`); return row[row.indexOf(t) + (back ? -1 : 1)] || null;
  }
  const all = $$("input[data-p], input[data-h]").filter(x => x.offsetParent !== null);
  return all[all.indexOf(t) + (back ? -1 : 1)] || null;
}
document.addEventListener("keydown", e => {
  const t = e.target;
  if (e.key !== "Enter" || e.isComposing || !(t.matches && t.matches(NUMF))) return;
  e.preventDefault();
  t._ref = null; clearRefMarks();
  commitCell(t);
  const n = cellAfter(t, e.shiftKey);
  if (n) { n.focus(); } else t.blur();
}, true);
document.addEventListener("change", e => { const t = e.target; if (t.matches && t.matches(NUMF)) { setFormula(t, t.value); scheduleCalc(0); } }, true);
document.addEventListener("focusout", e => { const t = e.target; if (t.matches && t.matches(NUMF) && t.dataset.formula !== undefined) showComputed(t); }, true);
function applyResolved(rv) {
  if (!rv) return;
  fErrs = {};
  (rv.errors || []).forEach(e => { fErrs[(e.where === "line" ? "line:" + e.i : e.where + ":") + ":" + e.k] = e.msg; });
  (rv.lines || []).forEach((o, i) => { const l = job.lines[i]; if (!l || !l._f) return; for (const [k, v] of Object.entries(o)) if (l._f[k]) l[k] = v === null ? 0 : v; });
  for (const [k, v] of Object.entries(rv.params || {})) if ((job.params_f || {})[k]) job.params[k] = v === null ? 0 : v;
  for (const [k, v] of Object.entries(rv.header || {})) if ((job.header_f || {})[k]) job.header[k] = v === null ? "" : v;
  $$(NUMF).forEach(el => { if (el.dataset.formula !== undefined) { el.dataset.rf = el.dataset.formula; if (el !== document.activeElement) showComputed(el); } markFormula(el); });
}
// keep or drop the formula of one field when reading the screen
function takeFormula(store, k, el) {
  const raw = el.dataset.formula !== undefined ? el.dataset.formula : el.value;
  if (isF(raw)) { store.f[k] = raw.trim(); return true; }
  if (store.f[k] !== undefined) delete store.f[k];
  return false;
}
// Read every visible input into the job. Called before EVERY calculation, save and export,
// so what is on screen is always what is calculated, whatever events the browser fired.
function readDom() {
  if (!job) return;
  job.params_f = job.params_f || {}; job.header_f = job.header_f || {};
  $$("[data-p]").forEach(i => { if (takeFormula({f: job.params_f}, i.dataset.p, i)) return;
    if (i.dataset.p === "freight" && i.value.trim() === "") { job.params.freight = ""; return; }   // blank B7 = not specified (v1.3.3: duty blocked)
    const v = parseNum(i.value); job.params[i.dataset.p] = i.dataset.pct ? v / 100 : v; });
  $$("[data-h]").forEach(i => { if (i.dataset.h === "container_count" && takeFormula({f: job.header_f}, "container_count", i)) return; job.header[i.dataset.h] = i.value; });
  if (!Object.keys(job.params_f).length) delete job.params_f;
  if (!Object.keys(job.header_f).length) delete job.header_f;
  syncContainers();
  $$("#grid [data-i][data-k]").forEach(el => {
    const i = +el.dataset.i, k = el.dataset.k, l = job.lines[i];
    if (!l) return;
    if (k === "hs") {
      const next = el.value.replace(/\s/g, "");
      if (l.hs_suggested && next !== String(l.hs || "")) { l.hs_suggested = false; l.hs_reason = ""; }
      l.hs = next;
    }
    else if (TEXT_KEYS.has(k)) l[k] = el.value;
    else {
      l._f = l._f || {};
      const isFormula = takeFormula({f: l._f}, k, el);
      if (!Object.keys(l._f).length) delete l._f;
      if (isFormula) return;                       // the value comes back from the server (resolved)
      const v = parseNum(el.value); l[k] = PCT.has(k) ? +(v / 100).toFixed(10) : v;
    }
  });
  job.note = $("#note").value;
}
// Container size/count text ("2x40", "1x20+2x40", "40HC") -> [[count, size]]
function parseContainers(t) {
  t = String(t || ""); const out = []; let m; const re = /(\d+)\s*[x×*]\s*(\d{2})/gi;
  while ((m = re.exec(t))) if (+m[1] > 0) out.push([+m[1], m[2]]);
  if (!out.length) { const re2 = /(?:^|[^\dx×*])(20|40|45)\s*(?:'|ft|feet|hc|hq|gp|dv)+/gi; while ((m = re2.exec(t))) out.push([1, m[1]]); }
  return out;
}
let rates = {"40": 3000, "20": 2000};
function syncContainers() {
  const parts = parseContainers(job.header.containers), cntEl = $("[data-h=container_count]"), hint = $("#cntHint");
  const n = parts.reduce((a, p) => a + p[0], 0);
  // keep D47 consistent: fill "No. of containers" from the size/count text unless staff typed their own number
  if (n && cntEl && (cntEl.value.trim() === "" || cntEl.value.trim() === String(job.header._cnt_auto || ""))) {
    cntEl.value = n; job.header.container_count = String(n); job.header._cnt_auto = n;
  }
  if (!hint) return;
  if (!parts.length) { hint.textContent = job.header.containers ? "Size not recognised – write it like 2x40, 1x20 or 1x20+2x40." : ""; return; }
  const unknown = parts.filter(p => !(p[1] in rates));
  const exp = unknown.length ? null : parts.reduce((a, p) => a + p[0] * rates[p[1]], 0);
  hint.textContent = parts.map(p => p[0] + "x" + p[1]).join(" + ") + " = " + n + " container" + (n > 1 ? "s" : "") +
    (exp !== null ? ` · expected freight USD ${exp.toLocaleString("en-US")} (B7 is not changed automatically)` : ` · no default rate for ${unknown.map(p => p[1] + "ft").join(", ")}`);
}
function showRates(r) { if (r) rates = r; if ($("#rate40")) { $("#rate40").value = rates["40"]; $("#rate20").value = rates["20"]; } }
function toast(m, ms = 2500) { const t = $("#toast"); t.textContent = m; t.classList.remove("hidden"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), ms); }
async function api(path, opts = {}) {
  if (path.startsWith("/api/")) path = "/api/customs/engine" + path.slice(4);
  const r = await fetch(path, Object.assign({headers: opts.body && !(opts.body instanceof FormData) ? {"Content-Type": "application/json"} : {}}, opts));
  if (r.status === 401) { showLogin(); throw new Error("login"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const post = (p, b) => api(p, {method: "POST", body: b instanceof FormData ? b : JSON.stringify(b)});

function blankLine() { return {desc: "", hs: "", qty: 0, gw: 0, cbm: 0, sqm: 0, fob_mode: "manual", fob: 0, fob_rate: 0, duty: 0.25, spec: 0, exc_rate: 0, exc_amt: 0, basis: "kg", eip: 0}; }
async function newJob() {
  const d = await api("/api/defaults");
  showRates(d.freight_rates);
  job = {header: {}, params: d.params, lines: [blankLine()], confirmations: {}, note: "", pl_total_gw: null};
  last = null; fErrs = {};
  loadForm(); renderGrid(); scheduleCalc(0);
}

// ---------- login / status
function showLogin(setup) {
  $("#login").classList.remove("hidden");
  $("#loginMsg").textContent = setup ? "First start: choose an office PIN (at least 4 characters). Staff will type it on every PC/phone." : "Enter the office PIN.";
  $("#loginBtn").textContent = setup ? "Set PIN" : "Open";
  $("#login").dataset.setup = setup ? "1" : "";
  // focus the PIN box only if the user is not already typing somewhere (e.g. initials) - otherwise their text lands in the PIN
  setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || a.id === "loginBtn") $("#pin").focus(); }, 50);
}
$("#loginBtn").onclick = async () => {
  $("#loginErr").textContent = "";
  try {
    const setup = $("#login").dataset.setup;
    await post(setup ? "/api/setup" : "/api/login", {pin: $("#pin").value, initials: $("#initials").value});
    if (setup) await post("/api/login", {pin: $("#pin").value, initials: $("#initials").value});
    $("#login").classList.add("hidden"); $("#pin").value = ""; boot();
  } catch (e) { $("#loginErr").textContent = e.message; }
};
$("#pin").addEventListener("keydown", e => { if (e.key === "Enter") $("#loginBtn").click(); });
$("#logoutBtn").onclick = async () => { await post("/api/logout", {}); location.reload(); };

function showNet(s) {
  const c = $("#conn");
  if (s.online === true) { c.textContent = "● Online – live HS checks"; c.className = "pill on"; c.title = "Internet OK: tariff text is fetched online, plus the bundled EAC CET 2022 and past sheets."; }
  else if (s.online === false) { c.textContent = "● Offline – using built-in tariff"; c.className = "pill off"; c.title = "No internet: checks use the bundled EAC CET 2022 and past sheets. Calculation is not affected."; }
  const urls = s.lan_urls || [];
  $("#lan").innerHTML = urls.length ? "Open from other devices: <b>" + urls.map(esc).join("</b> or <b>") + "</b>" : "Only on this PC (no network): <b>" + esc(s.local_url || location.origin) + "</b>";
}
async function pollNet() { try { const n = await api("/api/netinfo"); status.online = n.online; showNet(Object.assign(status, n)); } catch (e) {} }

async function boot() {
  status = await api("/api/status");
  $(".brand small").textContent = "Kenya / EAC import duty & taxes · v" + status.version +
    (status.rates_updated ? " · rates updated " + status.rates_updated + (status.rates_hs ? " (" + status.rates_hs + " HS codes from past ACD sheets)" : "") : "");
  showNet(status);
  if (!status.authed) { showLogin(status.needs_setup && status.is_host); if (status.needs_setup && !status.is_host) $("#loginMsg").textContent = "The PIN has not been set yet. Open the calculator on the host PC first."; return; }
  $("#who").textContent = status.user ? "👤 " + status.user : "";
  const saved = localStorage.getItem("dutycalc.job");
  if (saved) { try { job = JSON.parse(saved); loadForm(); renderGrid(); scheduleCalc(0); } catch (e) { await newJob(); } } else await newJob();
  setInterval(pollNet, 20000);
}

// ---------- header + params form
function loadForm() {
  $$("[data-h]").forEach(i => { i.value = job.header[i.dataset.h] ?? ""; delete i.dataset.formula; });
  $$("[data-p]").forEach(i => { const v = job.params[i.dataset.p]; i.value = i.dataset.pct ? pctShow(v) : (v ?? ""); delete i.dataset.formula; });
  for (const [k, f] of Object.entries(job.params_f || {})) { const el = $(`[data-p="${k}"]`); if (el) { el.dataset.formula = f; showComputed(el); } }
  for (const [k, f] of Object.entries(job.header_f || {})) { const el = $(`[data-h="${k}"]`); if (el) { el.dataset.formula = f; showComputed(el); } }
  $$(NUMF).forEach(markFormula);
  $("#note").value = job.note || "";
  syncFxCurrencyUi();
}
function invoiceCurrencyCode() {
  const raw = String((job && job.params && job.params.currency) || (job && job.invoice_currency) || "USD").toUpperCase();
  return raw === "RMB" ? "CNY" : raw;
}
function fxPlausibility(currency, b6, kesUsd) {
  const rate = Number(b6) || 0;
  if (!(rate > 0)) return "";
  const derived = (currency === "CNY" || currency === "RMB") && job && job.params && job.params.source_per_usd
    ? (kesUsd / Number(job.params.source_per_usd)) : 0;
  if ((currency === "CNY" || currency === "RMB") && rate >= 80 && rate <= 180)
    return `B6 is ${rate}, which looks like a KES/USD rate. This invoice is in RMB (CNY), so B6 should be KES per CNY (about ${derived ? derived.toFixed(2) : "18–19"}).`;
  if (currency === "USD" && rate >= 12 && rate <= 28)
    return `B6 is ${rate}, which looks like a KES/CNY rate. This invoice is in USD, so B6 should be KES per USD (about ${kesUsd || 130}).`;
  const ranges = {USD: [80, 180], CNY: [12, 28], EUR: [90, 210], AED: [20, 50], INR: [0.8, 3.2], KES: [0.9, 1.1]};
  const range = ranges[currency];
  if (range && (rate < range[0] || rate > range[1]))
    return `B6 ${rate} is outside the plausible KES per ${currency} range (${range[0]}–${range[1]}).`;
  return "";
}
function syncFxCurrencyUi() {
  if (!job) return;
  const currency = invoiceCurrencyCode();
  const iso = currency === "CNY" ? "CNY" : currency;
  const label = $("#fxLabel");
  if (label) label.childNodes[0].textContent = `B6 Exchange rate (KES per ${iso})`;
  const wrap = $("#fxUsdWrap");
  if (wrap) wrap.classList.toggle("hidden", currency === "USD");
  const formula = $("#cifFormula");
  if (formula) formula.textContent = currency === "USD"
    ? "CIF (KES) = (FOB USD + freight share USD) × B6 (KES per USD). Freight in B7 stays USD. Freight is shared by gross weight."
    : `CIF (KES) = FOB (${iso}) × B6 (KES per ${iso}) + freight share (USD) × KES/USD. B7 freight stays USD. MSS and specific duty stay USD × KES/USD.`;
  const b6 = parseNum(($("[data-p=fx]") || {}).value);
  const kesUsd = parseNum(($("[data-p=fx_usd]") || {}).value) || (currency === "USD" ? b6 : 130);
  const warn = fxPlausibility(currency, b6, kesUsd);
  const box = $("#fxWarn");
  if (box) { box.textContent = warn; box.classList.toggle("hidden", !warn); }
  const confirmRow = $("#fxConfirmRow");
  const needs = currency !== "USD" && !job.params.fx_confirmed;
  if (confirmRow) confirmRow.classList.toggle("hidden", !needs);
  const fobHead = $$("#grid th").find(th => /FOB/.test(th.textContent || ""));
  if (fobHead) fobHead.childNodes[0].textContent = currency === "USD" ? "FOB (USD)" : `FOB (${iso})`;
}
window.syncFxCurrencyUi = syncFxCurrencyUi;
if ($("#fxConfirmBtn")) $("#fxConfirmBtn").onclick = () => {
  if (!job) return;
  readDom();
  const currency = invoiceCurrencyCode();
  const warn = fxPlausibility(currency, job.params.fx, job.params.fx_usd || 130);
  if (warn && !confirm(warn + "\n\nConfirm this B6 rate anyway?")) return;
  job.params.fx_confirmed = true;
  persist();
  syncFxCurrencyUi();
  toast("B6 exchange rate confirmed for " + currency);
};
// Live recalculation: any typing, pick from a list, paste, Tab, Enter or leaving a cell recalculates.
const LIVE = "[data-p],[data-h],#note,#grid [data-i][data-k]";
["input", "change", "paste", "focusout"].forEach(ev => document.addEventListener(ev, e => {
  if (e.target.matches && e.target.matches(LIVE)) scheduleCalc(ev === "input" || ev === "paste" ? 350 : 0);
}, true));
document.addEventListener("keyup", e => { if ((e.key === "Enter" || e.key === "Tab") && e.target.matches && e.target.matches(LIVE)) scheduleCalc(0); }, true);
function persist() { localStorage.setItem("dutycalc.job", JSON.stringify(job)); }

// ---------- grid
const COLS = [
  ["sel", "", ""], ["n", "A", "No."], ["desc", "B", "Description"], ["hs", "C", "HS Code"], ["qty", "D", "Qty"], ["gw", "E", "GW (kg)"], ["cbm", "F", "Vol (CBM)"], ["sqm", "", "SQM (m²)"],
  ["fob", "G", "FOB (USD)"], ["freight", "H", "Freight share USD", 1], ["cv_usd", "I", "CV (USD)", 1], ["cv_kes", "J", "CV (KES)", 1], ["tonnes", "K", "Tonnes", 1],
  ["duty", "L", "Duty %"], ["spec", "M", "Spec duty USD/t"], ["spec_kes", "N", "Spec duty KES", 1], ["adval", "O", "Ad valorem KES", 1], ["duty_kes", "P", "Import duty KES", 1],
  ["exc_rate", "Q", "Excise %"], ["exc_amt", "R", "Excise spec. amt"], ["basis", "S", "Basis"], ["excise", "T", "Excise KES", 1], ["vat", "U", "VAT KES", 1],
  ["idf", "V", "IDF/RDL KES", 1], ["mss", "W", "MSS KES", 1], ["eip", "X", "EIP levy %"], ["eip_kes", "Y", "EIP amount", 1], ["total", "Z", "Total taxes KES"]];
const RES_KEY = {duty_kes: "duty", eip_kes: "eip"};
function numInput(i, k, v, l, extra = "") {
  const f = l && l._f && l._f[k], err = f && fErrs["line:" + i + ":" + k];
  const shown = f ? (err ? f : (v === "" || v === null || v === undefined ? "" : PCT.has(k) ? pctShow(v) : +Number(v).toFixed(6))) : (PCT.has(k) ? pctShow(v) : (v ?? ""));
  return `<input class="num${f ? " fx" : ""}${err ? " fx-err" : ""}" type="text" inputmode="decimal" autocomplete="off" data-i="${i}" data-k="${k}" value="${esc(shown)}"` +
    (f ? ` data-formula="${esc(f)}"` : "") + ` title="${esc(f ? "Formula: " + f + (err ? "  –  ERROR: " + err : "  (click to edit)") : FX_TIP)}" ${extra}>`;
}
function rowHtml(l, i) {
  const fobCell = (l.fob_mode === "perkg" || l.fob_mode === "perunit")
    ? `<td class="in fobc"><select data-i="${i}" data-k="fob_mode">${fobOpts(l.fob_mode)}</select>${numInput(i, "fob_rate", l.fob_rate, l)}<span id="fob${i}" class="fobv"></span></td>`
    : `<td class="in fobc"><select data-i="${i}" data-k="fob_mode">${fobOpts(l.fob_mode)}</select>${numInput(i, "fob", l.fob, l)}</td>`;
  return `<tr data-row="${i}"><td><input type="checkbox" class="sel" data-i="${i}"></td><td>${i + 1}<span id="bd${i}"></span></td>
  <td class="in desc"><input data-i="${i}" data-k="desc" value="${esc(l.desc)}" title="${esc(l.desc_cn || "")}"></td>
  <td class="in hs" id="hs${i}"><input data-i="${i}" data-k="hs" value="${esc(l.hs)}" autocomplete="off" title="${l.hs_suggested ? esc(l.hs_reason || "Suggested HS code. You can edit it.") : (l.hs_supplier ? "Supplier HS: " + esc(l.hs_supplier) : "")}">${l.hs_suggested ? `<small class="hs-sug" title="${esc(l.hs_reason || "")}">suggested</small>` : ""}</td>
  <td class="in">${numInput(i, "qty", l.qty, l)}</td><td class="in" id="gw${i}">${numInput(i, "gw", l.gw, l)}</td><td class="in">${numInput(i, "cbm", l.cbm, l)}</td><td class="in" id="sqmc${i}">${numInput(i, "sqm", l.sqm, l, 'style="width:62px"')}</td>${fobCell}
  ${["freight", "cv_usd", "cv_kes", "tonnes"].map(k => `<td class="calc c" id="${k}${i}"></td>`).join("")}
  <td class="in" id="dutyc${i}">${numInput(i, "duty", l.duty, l, 'list="dutyList" style="width:62px"')}</td>
  <td class="in" id="specc${i}">${numInput(i, "spec", l.spec, l)}</td>
  ${["spec_kes", "adval", "duty_kes"].map(k => `<td class="calc ${k === "duty_kes" ? "" : "c"}" id="${k}${i}"></td>`).join("")}
  <td class="in">${numInput(i, "exc_rate", l.exc_rate, l, 'style="width:52px"')}</td>
  <td class="in" id="excamtc${i}">${numInput(i, "exc_amt", l.exc_amt, l)}</td>
  <td class="in"><select data-i="${i}" data-k="basis" title="kg multiplies the specific excise by weight. UNIT multiplies it by Qty. The higher of that specific excise and the excise % is charged."><option value="kg" ${String(l.basis || "kg").trim().toLowerCase() === "unit" ? "" : "selected"}>kg</option><option value="unit" ${String(l.basis || "").trim().toLowerCase() === "unit" ? "selected" : ""}>UNIT</option></select></td>
  ${["excise", "vat", "idf", "mss"].map(k => `<td class="calc ${k === "excise" || k === "vat" ? "" : "c"}" id="${k}${i}"></td>`).join("")}
  <td class="in">${numInput(i, "eip", l.eip, l, 'style="width:48px"')}</td>
  <td class="calc c" id="eip_kes${i}"></td><td class="calc big" id="total${i}"></td></tr>`;
}
function fobOpts(m) { return [["invoice", "Invoice"], ["manual", "Typed"], ["perkg", "USD/kg×GW"], ["perunit", "USD/unit×Qty"]].map(([v, t]) => `<option value="${v}" ${m === v ? "selected" : ""}>${t}</option>`).join(""); }
function renderGrid() {
  const head = "<tr>" + COLS.map(([k, L, t, c]) => `<th class="${c ? "c" : ""}"${k === "sqm" ? ' title="Optional: square metres for tiles/glass (not in the Excel template). Feeds the confirm-SQM check and =...*SQM formulas."' : ""}>${k === "sel" ? '<input type="checkbox" id="selAll">' : (L || "&nbsp;") + "<small>" + t + "</small>"}</th>`).join("") + "</tr>";
  const tot = `<tr class="tot"><td></td><td colspan="3">TOTALS</td>` + COLS.slice(4).map(([k, L, t, c]) => `<td class="${c ? "c " : ""}" id="t_${k}"></td>`).join("") + "</tr>";
  $("#grid").innerHTML = "<thead>" + head + "</thead><tbody>" + job.lines.map(rowHtml).join("") + tot + "</tbody>";
  $("#selAll").onchange = e => $$(".sel").forEach(c => c.checked = e.target.checked);
  if (last) paint(last);
}
$("#grid").addEventListener("input", e => {
  const t = e.target;
  if (t.dataset.k === "hs") hsLookup(t, +t.dataset.i);
});
$("#grid").addEventListener("change", e => {
  const t = e.target, i = +t.dataset.i;
  if (t.dataset.k === "fob_mode") {
    readDom();
    const l = job.lines[i], m = t.value; l.fob_mode = m;
    if (m === "invoice" && l.invoice_fob) l.fob = l.invoice_fob;
    if ((m === "perkg") && !l.fob_rate) { const mem = last && last.hs[i] && last.hs[i].memory; if (mem && mem.last_usd_per_kg) l.fob_rate = mem.last_usd_per_kg; }
    renderGrid(); scheduleCalc();
  }
});
$("#compact").onchange = e => document.body.classList.toggle("compact", e.target.checked);

// ---------- HS suggestions pop-up (CET + past sheets)
let hsTimer;
function hsLookup(input, i) {
  clearTimeout(hsTimer);
  const q = input.value.trim();
  hsTimer = setTimeout(async () => {
    const qq = q.length >= 2 ? q : (job.lines[i].desc || "").split(/\s+/).slice(0, 2).join(" ");
    if (qq.length < 2) return hidePop();
    const r = await api("/api/hs_search?q=" + encodeURIComponent(qq));
    if (!r.results.length) return hidePop();
    const pop = $("#hsPop"), rect = input.getBoundingClientRect();
    pop.innerHTML = r.results.map(x => `<div data-hs="${x.hs}"><b>${x.hs}</b> ${esc(x.desc)} <i>${esc(x.rate || "")} · ${esc(x.src)}</i></div>`).join("");
    pop.style.left = (rect.left + window.scrollX) + "px"; pop.style.top = (rect.bottom + window.scrollY) + "px";
    pop.classList.remove("hidden"); pop.dataset.i = i;
  }, 250);
}
function hidePop() { $("#hsPop").classList.add("hidden"); }
$("#hsPop").addEventListener("mousedown", e => {
  const d = e.target.closest("[data-hs]"); if (!d) return;
  readDom(); const i = +$("#hsPop").dataset.i; job.lines[i].hs = d.dataset.hs;
  $(`input[data-i="${i}"][data-k="hs"]`).value = d.dataset.hs; hidePop(); scheduleCalc(0);
});
document.addEventListener("click", e => { if (!e.target.closest("#hsPop") && e.target.dataset.k !== "hs") hidePop(); });
$("#grid").addEventListener("focusin", e => { if (e.target.dataset.k === "hs") hsLookup(e.target, +e.target.dataset.i); });

// ---------- live calc + checks (debounced)
function scheduleCalc(ms = 350) { clearTimeout(calcTimer); calcTimer = setTimeout(runCalc, ms); }
async function runCalc() {
  if (!job) return;
  readDom(); persist();
  const seq = ++calcSeq;
  $("#checkState").textContent = "checking…";
  try {
    const r = await post("/api/calc", {job});
    if (seq !== calcSeq) return;
    last = r; if (r.freight_rates) { rates = r.freight_rates; } applyResolved(r.resolved);
    let filled = false;
    (r.suggestions || []).forEach((sug, i) => {
      const line = job.lines[i];
      if (!line || !sug || !sug.confident || String(line.hs || "").trim()) return;
      line.hs = sug.hs; line.hs_suggested = true; line.hs_reason = sug.reason || "";
      if (sug.duty !== null && sug.duty !== undefined) line.duty = sug.duty;
      if (sug.spec !== null && sug.spec !== undefined) line.spec = sug.spec;
      filled = true;
    });
    if (filled) { persist(); renderGrid(); scheduleCalc(0); return; }
    persist(); paint(r); syncContainers(); advisePrices("calc");
    if (r.online !== undefined && status.online !== r.online) { status.online = r.online; showNet(status); }
  } catch (e) {
    if (e.message !== "login") { $("#checkState").textContent = "Calculation failed: " + e.message + " – retrying"; setTimeout(() => scheduleCalc(0), 3000); }
  }
}
const FR_MSG = "Enter the FREIGHT (USD) in B7 first. Freight is required and cannot be blank or zero.";
function paint(r) {
  const frEl = $("[data-p=freight]"); if (frEl) frEl.classList.toggle("need", !!r.freight_missing);
  if (r.freight_missing) {                      // AYG: freight must always be specified before any duty calculation
    $$("#grid td.calc, [id^=t_], [id^=duty_kes], [id^=eip_kes], [id^=fob]").forEach(el => { if (el.id && !/^t_(qty|gw|cbm|sqm|fob)$/.test(el.id) && !/^fob\d/.test(el.id)) el.textContent = ""; });
    $("#summary").innerHTML = `<tr><td colspan="2"><div class="frblock" id="frBlocked">⚠ ${FR_MSG}</div></td></tr>`;
    paintComments(r.comments); syncFxCurrencyUi(); return;
  }
  r.res.lines.forEach((L, i) => {
    for (const k of ["freight", "cv_usd", "cv_kes", "spec_kes", "adval", "excise", "vat", "idf", "mss", "total"]) { const el = $("#" + k + i); if (el) el.textContent = f2(L[k]); }
    const tn = $("#tonnes" + i); if (tn) tn.textContent = f3(L.tonnes);
    const dk = $("#duty_kes" + i); if (dk) dk.textContent = f2(L.duty);
    const ek = $("#eip_kes" + i); if (ek) ek.textContent = f2(L.eip);
    const fv = $("#fob" + i); if (fv) fv.textContent = "= " + f2(L.fob);
  });
  const T = r.res.totals;
  const tmap = {sqm: [job.lines.reduce((a, l) => a + (+l.sqm || 0), 0), 2], qty: [T.qty, 0], gw: [T.gw, 2], cbm: [T.cbm, 3], fob: [T.fob, 2], freight: [T.freight, 2], cv_usd: [T.cv_usd, 2], cv_kes: [T.cv_kes, 2], tonnes: [T.tonnes, 3],
    spec_kes: [T.spec_kes, 2], adval: [T.adval, 2], duty_kes: [T.duty, 2], excise: [T.excise, 2], vat: [T.vat, 2], idf: [T.idf, 2], mss: [T.mss, 2], eip_kes: [T.eip, 2], total: [T.total, 2]};
  for (const [k, [v, d]] of Object.entries(tmap)) { const el = $("#t_" + k); if (el) el.textContent = Number(v || 0).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d}); }
  const cnt = parseNum(job.header.container_count);
  const rows = [["Total CV (USD)", "USD " + f2(T.cv_usd)], ["Total CV (KES)", "KES " + f2(T.cv_kes)], ["Total Import Duty", "KES " + f2(T.duty)], ["Total Excise Duty", "KES " + f2(T.excise)],
    ["Total VAT", "KES " + f2(T.vat)], ["Total IDF/RDL", "KES " + f2(T.idf)], ["Total MSS Levy", "KES " + f2(T.mss)], ["Total EIP Levy (in grand total)", "KES " + f2(T.eip)],
    ["GRAND TOTAL PAYABLE", "KES " + f2(T.total), "grand"], ["No. of Containers (D47)", cnt ? cnt : "— enter in Shipment details"], ["Payable per Container (D48)", cnt ? "KES " + f2(T.total / cnt) : "—"]];
  $("#summary").innerHTML = rows.map(([a, b, c]) => `<tr class="${c || ""}"><td>${a}</td><td>${b}</td></tr>`).join("");
  paintComments(r.comments);
  syncFxCurrencyUi();
}
let priceAdviceTimer = 0;
function advisePrices(kind) {
  clearTimeout(priceAdviceTimer);
  priceAdviceTimer = setTimeout(async () => {
    const lines = kind === "cross"
      ? (cc && cc.lines || []).map(l => ({ description: l.desc || "", hsCode: l.hs || "", declaredPerKg: (+l.inputs?.gw > 0 ? (+l.inputs.fob || 0) / +l.inputs.gw : null) }))
      : (job.lines || []).map(l => ({ description: l.desc || "", hsCode: l.hs || "", declaredPerKg: (+l.gw > 0 ? (+l.fob || 0) / +l.gw : null), originalPerKg: (+l.gw > 0 && +l.invoice_fob > 0 ? +l.invoice_fob / +l.gw : null) }));
    const useful = lines.filter(l => l.description && l.declaredPerKg);
    if (!useful.length) return;
    try {
      const res = await fetch("/api/customs/previous-values/price-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lines: useful, estimated: useful.every(l => !l.originalPerKg) }) });
      const body = await res.json();
      const notes = (body.results || []).map(r => r.advisory).filter(Boolean);
      const box = kind === "cross" ? $("#ccNotes") : $("#comments");
      if (!box || !notes.length) return;
      const old = box.querySelector(".price-advice");
      if (old) old.remove();
      box.insertAdjacentHTML("afterbegin", `<div class="price-advice cm warn"><span class="lvl">CHECK</span>${notes.map(n => esc(n)).join("<br>")}</div>`);
    } catch (e) {}
  }, 1200);
}
function paintComments(cs) {
  $$("#grid td").forEach(td => td.classList.remove("flag-error", "flag-warn"));
  $$("#grid .hs-inline").forEach(el => el.remove());
  $$("[id^=bd]").forEach(b => b.innerHTML = "");
  const per = {};
  cs.forEach(c => {
    if (!c.line || c.confirmed || c.level === "info") return;
    const i = c.line - 1, cell = c.code.startsWith("hs") ? "#hs" + i : c.code.startsWith("duty") || c.code.startsWith("spec") ? (c.code.startsWith("spec") ? "#specc" + i : "#dutyc" + i) : c.code === "gw_missing" ? "#gw" + i : null;
    if (cell && $(cell)) $(cell).classList.add("flag-" + c.level);
    if (String(c.code || "").startsWith("hs") && $( "#hs" + i )) {
      const note = document.createElement("div");
      note.className = "hs-inline";
      note.textContent = c.raw || c.msg;
      $("#hs" + i).appendChild(note);
    }
    per[i] = per[i] || {}; per[i][c.level] = (per[i][c.level] || 0) + 1;
  });
  for (const [i, o] of Object.entries(per)) { const b = $("#bd" + i); if (b) b.innerHTML = Object.entries(o).map(([l, n]) => `<span class="badge ${l}">${n}</span>`).join(""); }
  const open = cs.filter(c => !c.confirmed && c.level !== "info").length;
  $("#checkState").textContent = (cs.length ? `${open} open, ${cs.length - open} confirmed/info` : "no issues") + (status.online ? " · online" : " · offline");
  const order = {error: 0, warn: 1, info: 2};
  cs.sort((a, b) => (!!a.confirmed - !!b.confirmed) || (order[a.level] - order[b.level]) || ((a.line || 999) - (b.line || 999)));
  const card = c => `<div class="cm ${c.confirmed ? "ok" : c.level}" data-id="${c.id}">
    <span class="lvl">${c.confirmed ? "✔ CONFIRMED OK by " + esc(c.confirmed.by) + " " + esc(c.confirmed.at || "") : {error: "ERROR", warn: "CHECK", info: "NOTE"}[c.level]}</span>${esc(c.msg)}
    <div class="btns">${!c.confirmed && c.apply ? `<button data-apply="${c.id}" class="primary">Apply suggestion: ${esc(c.apply_label || "")}</button>` : ""}
    ${!c.confirmed && c.level !== "info" ? `<button data-confirm="${c.id}">Keep mine (confirm)</button>` : ""}${c.confirmed ? `<button data-unconfirm="${c.id}">Undo confirm</button>` : ""}
    ${c.line ? `<button data-goto="${c.line}">Edit line ${c.line}</button>` : ""}</div></div>`;
  const main = cs.filter(c => c.level !== "info" || c.confirmed), notes = cs.filter(c => c.level === "info" && !c.confirmed);
  const wasOpen = $("#notesBox") && $("#notesBox").open;
  $("#comments").innerHTML = (main.length ? main.map(card).join("") : '<p class="hint">No open issues. Checks run as you type.</p>') +
    (notes.length ? `<details id="notesBox" ${wasOpen ? "open" : ""}><summary>${notes.length} note(s) – rate history / CET differences (printed on the sheet)</summary>${notes.map(card).join("")}</details>` : "");
}
$("#comments").addEventListener("click", e => {
  const b = e.target; if (!last) return;
  const find = id => last.comments.find(c => c.id === id);
  readDom();
  if (b.dataset.apply) {
    const c = find(b.dataset.apply), targets = c.lines || [c.line];
    targets.forEach(n => { const l = job.lines[n - 1]; Object.assign(l, c.apply); if (c.apply.fob_rate !== undefined) l.fob_mode = "perkg"; });
    renderGrid(); scheduleCalc(0); toast("Applied to line " + targets.join(", "));
  } else if (b.dataset.confirm) {
    let who = prompt("Your initials to confirm this is correct:", status.user || "");
    if (!who) return;
    job.confirmations[b.dataset.confirm] = {by: who.toUpperCase().slice(0, 8), at: new Date().toLocaleString("en-GB", {dateStyle: "short", timeStyle: "short"})};
    scheduleCalc(0);
  } else if (b.dataset.unconfirm) { delete job.confirmations[b.dataset.unconfirm]; scheduleCalc(0); }
  else if (b.dataset.goto) { const inp = $(`input[data-i="${b.dataset.goto - 1}"][data-k="hs"]`); inp.scrollIntoView({block: "center"}); inp.focus(); }
});

// ---------- line tools
const selected = () => $$(".sel").filter(c => c.checked).map(c => +c.dataset.i).sort((a, b) => a - b);
$("#addBtn").onclick = () => { readDom(); job.lines.push(blankLine()); renderGrid(); scheduleCalc(); };
$("#delBtn").onclick = () => { readDom(); const s = selected(); if (!s.length) return toast("Tick the lines first"); job.lines = job.lines.filter((_, i) => !s.includes(i)); if (!job.lines.length) job.lines.push(blankLine()); renderGrid(); scheduleCalc(0); };
$("#mergeBtn").onclick = () => { readDom();
  const s = selected(); if (s.length < 2) return toast("Tick 2 or more lines to merge");
  const ls = s.map(i => job.lines[i]), fobs = s.map(i => last ? last.res.lines[i].fob : 0);
  const before = ls.reduce((a, l) => a + (+l.gw || 0), 0);
  const m = Object.assign({}, ls[0]);
  m.desc = [...new Set(ls.map(l => l.desc).filter(Boolean))].join(" / ");
  for (const k of ["qty", "gw", "cbm"]) m[k] = +ls.reduce((a, l) => a + (+l[k] || 0), 0).toFixed(4);
  const sameRate = ls.every(l => l.fob_mode === ls[0].fob_mode && l.fob_rate === ls[0].fob_rate);
  if ((m.fob_mode === "perkg" || m.fob_mode === "perunit") && sameRate) {} else { m.fob_mode = ls.every(l => l.fob_mode === "invoice") ? "invoice" : "manual"; m.fob = +fobs.reduce((a, b) => a + b, 0).toFixed(2); m.invoice_fob = m.fob; }
  if (new Set(ls.map(l => l.hs)).size > 1) toast("Merged lines had different HS codes – kept " + (m.hs || "the first") + ". Check it.", 5000);
  job.lines.splice(s[0], 0, m); job.lines = job.lines.filter((l, i) => !s.map(x => x >= s[0] ? x + 1 : x).includes(i));
  if (Math.abs(m.gw - before) > 0.01) toast("Weight check: merged GW differs!");
  else toast(`Merged ${s.length} lines · GW ${f2(before)} kg kept`);
  renderGrid(); scheduleCalc(0);
};
$("#splitBtn").onclick = () => { readDom();
  const s = selected(); if (s.length !== 1) return toast("Tick one line to split");
  const i = s[0], l = job.lines[i], parts = parseInt(prompt("Split into how many lines?", "2")) || 0; if (parts < 2) return;
  const out = [];
  for (let k = 0; k < parts; k++) { const c = Object.assign({}, l); for (const f of ["qty", "gw", "cbm", "fob", "invoice_fob"]) c[f] = +((+l[f] || 0) / parts).toFixed(4); out.push(c); }
  job.lines.splice(i, 1, ...out); renderGrid(); scheduleCalc(0); toast("Split into " + parts + " equal lines. Edit weights; the total-weight check stays on.");
};

// ---------- packing-list import
function showImportCheck(checks) {
  const box = $("#importCheck");
  if (!checks.length) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.classList.remove("hidden");
  box.innerHTML = `<b>Please confirm or re-check on the packing list</b><ul>${checks.map(item => `<li>${esc(item)}</li>`).join("")}</ul>
    <button type="button" id="importCheckHide">Dismiss</button>`;
  $("#importCheckHide").onclick = () => { box.classList.add("hidden"); };
}
$("#plFile").onchange = async e => { const f = e.target.files[0]; if (!f) return; if (window.PackingRegroup) window.PackingRegroup.rememberFile(f); const fd = new FormData(); fd.append("file", f); await doImport(fd); };
async function doImport(fd) {
  $("#impStatus").textContent = "Reading…";
  try {
    imp = await post("/api/import", fd);
    showImportCheck(imp.import_checks || []);
    if (imp.kind === "idf") { applyIdf(imp); $("#impStatus").textContent = "This PDF is an IDF – loaded in Confirm IDF DUTY above."; $("#idfSection").scrollIntoView({behavior: "smooth"}); return; }
    let previewed = false;
    if (window.PackingRegroup) {
      try { previewed = await window.PackingRegroup.afterUpload(null, imp); } catch (e) { previewed = false; }
    }
    if (previewed) {
      showImportCheck([]);
      $("#mapPanel").classList.add("hidden");
    }
    else if (!imp.lines.length) {
      $("#impStatus").textContent = `No item lines found on sheet "${(imp.chosen || {}).name || "?"}". Try another Sheet, or use Fix columns below (it is now open) to show where the table is.`;
      $("#mapPanel").classList.remove("hidden");
    }
    else {
      job.lines = imp.lines; job.pl_total_gw = imp.totals.gw; job.confirmations = {}; delete job.idf; delete job.pl_source;
      if (imp.containers.length && !job.header.container_nos) job.header.container_nos = imp.containers.join(" ");
      if (!job.header.container_count && imp.containers.length) job.header.container_count = imp.containers.length;
      if (!job.header.supplier) job.header.supplier = imp.file.replace(/\.[^.]+$/, "");
      if (imp.freight != null && Number(imp.freight) > 0) job.params.freight = Number(imp.freight);
      loadForm(); renderGrid(); scheduleCalc(0);
      const weightNote = imp.totals.gw ? `GW ${f2(imp.totals.gw)} kg` : "GW blank";
      $("#impStatus").textContent = `${imp.file}: ${imp.lines.length} lines · ${weightNote} · CBM ${f3(imp.totals.cbm)} · invoice USD ${f2(imp.totals.amount)}`;
    }
    $("#impPanel").classList.remove("hidden");
    $("#sheetSel").innerHTML = imp.sheets.map(s => `<option ${imp.chosen && s.name === imp.chosen.name ? "selected" : ""}>${esc(s.name)}</option>`).join("");
    $("#sheetSel").title = imp.sheets.map(s => `${s.name}: ${s.n_items} items`).join("\n");
    const ch = imp.chosen || {};
    $("#impNotes").textContent = [...(imp.notes || []), ...(ch.warnings || [])].join(" · ");
    buildMap(ch);
  } catch (e) { if (e.message !== "login") $("#impStatus").textContent = "Import failed: " + e.message; }
}
$("#sheetSel").onchange = () => { const fd = new FormData(); fd.append("saved", imp.saved); fd.append("sheet", $("#sheetSel").value); doImport(fd); };
$("#fixBtn").onclick = () => $("#mapPanel").classList.toggle("hidden");
const FIELDS = [["desc_en", "Description (English)"], ["desc_cn", "Description (Chinese)"], ["hs", "HS code"], ["qty", "Quantity (pcs/sets)"], ["pkgs", "Packages / cartons"], ["unit", "Unit"],
  ["nw", "Net weight (total)"], ["gw", "Gross weight (TOTAL kg)"], ["cbm", "Volume CBM (total)"], ["unit_price", "Unit price"], ["amount", "Amount / total value USD"]];
function buildMap(ch) {
  $("#hdrRow").value = (ch.header_row ?? 0) + 1; $("#twoRow").checked = !!ch.two_row;
  const opts = `<option value="">— none —</option>` + (ch.headers || []).map(h => `<option value="${h.col}">${h.letter}: ${esc(h.text || "(no title)")} — ${esc((h.samples || []).join(", "))}</option>`).join("");
  $("#mapTable").innerHTML = FIELDS.map(([k, t]) => `<tr><td>${t}</td><td><select data-f="${k}">${opts}</select></td></tr>`).join("");
  $$("#mapTable select").forEach(s => s.value = (ch.columns || {})[s.dataset.f] ?? "");
}
$("#mapApply").onclick = async () => {
  const cols = {}; $$("#mapTable select").forEach(s => { if (s.value !== "") cols[s.dataset.f] = +s.value; });
  const override = {row: Math.max(0, (parseInt($("#hdrRow").value, 10) || 1) - 1), two_row: $("#twoRow").checked, columns: cols};
  const fd = new FormData(); fd.append("saved", imp.saved); fd.append("sheet", $("#sheetSel").value); fd.append("override", JSON.stringify(override));
  await doImport(fd);
  if (imp.chosen && imp.chosen.signature) await post("/api/mapping", {signature: imp.chosen.signature, override});
  toast("Columns saved for this supplier layout");
};

// ---------- jobs, export, instructions
// New = a completely fresh calculator: no lines, header, typed values, formulas, IDF or Cross Check results left over
const FRESH = {};
["idfStatus", "ccStatus", "impStatus"].forEach(id => { const el = document.getElementById(id); if (el) FRESH[id] = el.innerHTML; });
function clearPanels() {
  imp = null; $("#impPanel").classList.add("hidden"); $("#plFile").value = "";
  for (const [id, h] of Object.entries(FRESH)) { const el = document.getElementById(id); if (el) el.innerHTML = h; }
  ["idfOut", "ccOut", "mapPanel"].forEach(id => { const el = document.getElementById(id); if (el) el.classList.add("hidden"); });
  ["idfFile", "ccFile", "idfFr", "idfCnt"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  $$("[data-p], [data-h]").forEach(el => { delete el.dataset.formula; el.classList.remove("fx", "fx-err"); });
  try { cc = null; } catch (e) {}
  if (window.resetPackingPlan) window.resetPackingPlan();
  if (window.PackingRegroup) window.PackingRegroup.reset();
  localStorage.removeItem("dutycalc.job");
}
$("#newBtn").onclick = async () => { if (confirm("Start a new calculation? Unsaved changes on screen will be cleared.")) { clearPanels(); await newJob(); } };
$("#refreshBtn").onclick = () => { readDom(); scheduleCalc(0); toast("Recalculated"); };
$("#saveBtn").onclick = async () => { readDom(); const r = await post("/api/jobs", job); job.id = r.id; persist(); toast("Saved: " + r.title); };
$("#openBtn").onclick = async () => {
  const r = await api("/api/jobs");
  $("#jobsList").innerHTML = r.jobs.length ? r.jobs.map(j => `<div data-job="${j.id}"><b>${esc(j.title)}</b> <span class="hint">${esc(j.saved)} ${esc(j.by || "")}</span></div>`).join("") : "<p class='hint'>Nothing saved yet.</p>";
  $("#jobsDlg").classList.remove("hidden");
};
$("#jobsList").onclick = async e => { const d = e.target.closest("[data-job]"); if (!d) return; job = await api("/api/jobs/" + d.dataset.job); job.confirmations = job.confirmations || {}; loadForm(); renderGrid(); scheduleCalc(0); $("#jobsDlg").classList.add("hidden"); };
document.addEventListener("click", e => {
  if (e.target && e.target.id === "exportAnywayBtn") {
    const banner = $("#exportWarn");
    if (banner) banner.dataset.proceed = "1";
    $("#exportBtn").click();
  }
});
$("#exportBtn").onclick = async () => {
  readDom(); await runCalc();
  if (last && last.freight_missing) { toast(FR_MSG, 5000); const f = $("[data-p=freight]"); if (f) f.focus(); return; }
  if (last) {
    const open = last.comments.filter(c => !c.confirmed && c.level !== "info");
    const banner = $("#exportWarn");
    if (open.length && banner && banner.dataset.proceed !== "1") {
      banner.classList.remove("hidden");
      banner.innerHTML = `${open.length} check(s) are still open. They will be printed as OPEN on the sheet. <button type="button" id="exportAnywayBtn">Export anyway</button>`;
      return;
    }
    if (banner) { banner.dataset.proceed = ""; banner.classList.add("hidden"); banner.innerHTML = ""; }
  }
  $("#exportBody").innerHTML = "Creating Excel and PDF…"; $("#exportDlg").classList.remove("hidden");
  try {
    const r = await post("/api/export", {job});
    $("#exportBody").innerHTML = `<p>Total payable: <b>KES ${f2(r.total)}</b></p>
      <p><a href="/api/customs/engine/download/${encodeURIComponent(r.xlsx)}">⬇ ${esc(r.xlsx)}</a></p>` +
      (r.pdf ? `<p><a href="/api/customs/engine/download/${encodeURIComponent(r.pdf)}">⬇ ${esc(r.pdf)}</a> <span class="hint">(made with ${esc(r.pdf_method)})</span></p>` : "<p class='err'>PDF could not be made.</p>") +
      `<p class="hint">Also saved in the shared data folder → output. Rates were remembered for next time.</p>`;
  } catch (e) { $("#exportBody").innerHTML = "<p class='err'>" + esc(e.message) + "</p>"; }
};
$("#estBtn").onclick = async () => {        // v1.3.5 printable DUTY ESTIMATE (duty and taxes only), opened in a new tab for printing
  readDom(); await runCalc();
  if (last && last.freight_missing) { toast(FR_MSG, 5000); const f = $("[data-p=freight]"); if (f) f.focus(); return; }
  const w = window.open("", "_blank");
  try {
    const r = await post("/api/estimate", {job});
    const url = "/api/customs/engine/loose/view/" + encodeURIComponent(r.pdf);
    if (w) w.location = url; else location.href = url;
    toast("Duty estimate " + r.ref + " ready – use Print in the PDF viewer", 4500);
  } catch (e) { if (w) w.close(); toast("Duty estimate not made: " + e.message, 5000); }
};
$("#instrBtn").onclick = async () => { const r = await api("/api/instructions"); $("#instrBody").innerHTML = r.rows.map(x => "<p>" + x.map(esc).join(" — ") + "</p>").join(""); $("#instrDlg").classList.remove("hidden"); };
// ---------- Cross Check ACD (read-only: shows findings, never changes the uploaded sheet; no apply buttons)
let cc = null;
// ---------- Confirm IDF DUTY (KRA Import Declaration Form)
$("#idfBtn").onclick = () => $("#idfSection").scrollIntoView({behavior: "smooth"});
$("#idfFile").onchange = async () => {
  const f = $("#idfFile").files[0]; if (!f) return;
  $("#idfStatus").textContent = "Reading " + f.name + "…";
  const fd = new FormData(); fd.append("file", f);
  try { applyIdf(await post("/api/idf", fd)); } catch (e) { if (e.message !== "login") $("#idfStatus").textContent = e.message; }
  $("#idfFile").value = "";
};
function applyIdf(r) {
  readDom();
  const h = r.idf, prevFx = parseNum(job.params.fx);
  job.header = {consignee: h.importer || "", bl: "", containers: "", container_count: "", container_nos: "",
    invoice: h.invoice_no || "", date: h.invoice_date || "", supplier: h.seller || "", idf_no: h.idf_no || ""};
  if (h.fx) job.params.fx = h.fx;
  job.params.freight = "";                       // the IDF has no container size: staff type freight or container size
  job.lines = r.lines; job.confirmations = {}; job.pl_total_gw = r.totals.net; job.pl_source = "the IDF net mass total";
  job.idf = {idf_no: h.idf_no, fx: h.fx, prev_fx: prevFx, currency: h.currency, fob_total: h.fob_total, net_total: r.totals.net,
    freight: h.freight, insurance: h.insurance, other: h.other, incoterm: h.incoterm, sum_checks: r.sum_checks, unreadable: r.unreadable, file: r.file};
  loadForm(); renderGrid(); scheduleCalc(0);
  $("#idfOut").classList.remove("hidden"); $("#idfFr").value = ""; $("#idfCnt").value = "";
  $("#idfStatus").textContent = `${r.file}: IDF ${h.idf_no || "?"} · ${r.items.length} item${r.items.length === 1 ? "" : "s"} read · FOB USD ${f2(r.totals.fob)} (IDF FOB Value ${h.fob_total != null ? f2(h.fob_total) : "?"}) · net mass ${f2(r.totals.net)} kg` + (r.unreadable.length ? ` · ${r.unreadable.length} NOT READ` : "");
  const kv = [["IDF No.", h.idf_no], ["Importer", h.importer], ["PIN", h.importer_pin], ["Seller", h.seller], ["Invoice", (h.invoice_no || "") + " " + (h.invoice_date || "")],
    ["Incoterm", h.incoterm], ["Currency / FX", (h.currency || "") + " " + (h.fx ?? "")], ["FOB Value", h.fob_total != null ? f2(h.fob_total) : ""],
    ["Freight", h.freight != null ? f2(h.freight) : "blank"], ["Insurance", h.insurance != null ? f2(h.insurance) : "blank"], ["Supply / discharge", (h.country_supply || "") + " → " + (h.port_discharge || "")], ["UCR", h.ucr]];
  $("#idfHead").innerHTML = kv.map(([k, v]) => `<b>${esc(k)}:</b> ${esc(v || "")}`).join(" · ");
  const idfWarn = r.hs_warnings || [];
  const idfLevel = r.headline_level || (idfWarn.length ? "warn" : "ok");
  $("#idfVerdict").className = "verdict " + idfLevel;
  $("#idfVerdict").textContent = (idfLevel === "warn" ? "⚠ " : "✔ ") + (r.headline || (idfWarn.length ? "HS description warning(s) to confirm" : "IDF items read. No HS description warnings."));
  $("#idfPdf").href = "/api/idf/export?fmt=pdf".replace("/api/", "/api/customs/engine/");
  $("#idfXlsx").href = "/api/idf/export?fmt=xlsx".replace("/api/", "/api/customs/engine/");
  const fobOk = h.fob_total == null || Math.abs(r.totals.fob - h.fob_total) < 0.005;
  $("#idfItems").innerHTML = "<tr><th>Item</th><th>Description (cleaned)</th><th>Origin</th><th>HS</th><th>Net mass kg (used as GW)</th><th>Qty</th><th>Unit</th><th>FOB</th><th>HS check</th></tr>" +
    r.items.map(i => `<tr class="${i.hs_warning ? "check" : ""}"><td>${i.no}</td><td>${esc(i.desc)}</td><td>${esc(i.origin)}</td><td>${esc(i.hs)}</td><td class="n">${f2(i.net)}</td><td class="n">${i.qty}</td><td>${esc(i.unit)}</td><td class="n">${f2(i.fob)}</td><td>${i.hs_warning ? `<span class="tag check">CHECK HS</span><div class="hint">${esc(i.hs_warning)}</div>` : "OK"}</td></tr>`).join("") +
    r.unreadable.map(u => `<tr class="diff"><td>${u.no || "?"}</td><td colspan="8"><b>NOT READ</b> – ${esc(u.why)}${u.text ? " — <code>" + esc(u.text.slice(0, 140)) + "</code>" : ""}</td></tr>`).join("") +
    `<tr class="${fobOk ? "" : "diff"}"><td></td><td><b>TOTAL</b></td><td></td><td></td><td class="n"><b>${f2(r.totals.net)}</b></td><td></td><td></td><td class="n"><b>${f2(r.totals.fob)}</b>${fobOk ? " ✔ = IDF FOB" : " ✖ IDF says " + f2(h.fob_total)}</td><td></td></tr>`;
  $("#idfNotes").innerHTML = [...r.sum_checks.map(m => `<p class="cm warn">${esc(m)}</p>`), ...r.notes.map(m => `<p class="cm info">${esc(m)}</p>`)].join("");
  idfFreightHint();
}
function idfFreightHint() {
  const fr = parseNum($("[data-p=freight]").value), parts = parseContainers($("[data-h=containers]").value);
  const box = $("#idfFreight"); if (!box) return;
  box.classList.toggle("done", fr > 0);
  $("#idfFrHint").textContent = fr > 0 ? `B7 freight = USD ${fr.toLocaleString("en-US")}` + (parts.length ? "" : " (no container size entered – fine)") :
    (parts.length ? "Container size entered – now type the freight in B7 (see the expected freight under Shipment details)." : "B7 is blank – type the freight (USD, or 0 if none). Duty is not calculated until freight is entered.");
}
$("#idfFr").addEventListener("input", () => { const el = $("[data-p=freight]"); el.value = $("#idfFr").value; scheduleCalc(350); idfFreightHint(); });
$("#idfCnt").addEventListener("input", () => { const el = $("[data-h=containers]"); el.value = $("#idfCnt").value; scheduleCalc(350); setTimeout(idfFreightHint, 400); });
document.addEventListener("input", e => { if (e.target.matches && e.target.matches("[data-p=freight],[data-h=containers]")) idfFreightHint(); }, true);
document.addEventListener("input", e => { if (e.target.matches && e.target.matches("[data-p=fx],[data-p=fx_usd]")) syncFxCurrencyUi(); }, true);
$("#ccBtn").onclick = () => $("#ccSection").scrollIntoView({behavior: "smooth"});
const CC_ORIGINALS_REQUIRED = "Either Original Packing List or Original Invoice must be provided — both cannot be Not provided.";
function ccFileChosen(id) { const f = $(id).files[0]; return !!(f && f.size); }
function syncCrossOriginals() {
  const packing = ccFileChosen("#ccPacking");
  const invoice = ccFileChosen("#ccInvoice");
  $("#ccPlFill").disabled = !invoice;
  $("#ccInvoiceFill").disabled = !packing;
  $("#ccPlReason").disabled = !invoice;
  $("#ccInvoiceReason").disabled = !packing;
  const blocked = !packing && !invoice;
  const msg = $("#ccOriginalsMsg");
  if (msg) { msg.textContent = blocked ? CC_ORIGINALS_REQUIRED : ""; msg.classList.toggle("hidden", !blocked); }
  $("#ccProceed").disabled = blocked;
  if ($("#ccFile").files[0]) $("#ccRun").disabled = blocked;
  return !blocked;
}
$("#ccFile").onchange = () => {
  if ($("#ccFile").files[0]) $("#ccOriginals").classList.remove("hidden");
  syncCrossOriginals();
};
$("#ccPacking").onchange = () => { if (ccFileChosen("#ccPacking")) $("#ccPlReason").value = ""; syncCrossOriginals(); };
$("#ccInvoice").onchange = () => { if (ccFileChosen("#ccInvoice")) $("#ccInvoiceReason").value = ""; syncCrossOriginals(); };
$("#ccPlFill").onclick = () => { if (!ccFileChosen("#ccInvoice")) { syncCrossOriginals(); return; } $("#ccPlReason").value = "Not provided"; };
$("#ccInvoiceFill").onclick = () => { if (!ccFileChosen("#ccPacking")) { syncCrossOriginals(); return; } $("#ccInvoiceReason").value = "Not provided"; };
$("#ccProceed").onclick = () => {
  if (!syncCrossOriginals()) { $("#ccStatus").textContent = CC_ORIGINALS_REQUIRED; return; }
  $("#ccStatus").textContent = "Noted. Run Cross Check ACD when you are ready. One original document can be Not provided.";
};
$("#ccRun").onclick = async () => {
  const f = $("#ccFile").files[0];
  const packing = $("#ccPacking").files[0];
  const invoice = $("#ccInvoice").files[0];
  if (!f) { $("#ccStatus").textContent = "Choose the finished ACD duty sheet."; return; }
  $("#ccOriginals").classList.remove("hidden");
  if (!syncCrossOriginals()) { $("#ccStatus").textContent = CC_ORIGINALS_REQUIRED; return; }
  $("#ccStatus").textContent = "Reading and recalculating " + f.name + "…"; $("#ccOut").classList.add("hidden");
  const fd = new FormData(); fd.append("file", f);
  if (packing) fd.append("packingList", packing);
  if (invoice) fd.append("invoice", invoice);
  if (!packing) fd.append("plReason", $("#ccPlReason").value.trim() || "Not provided");
  if (!invoice) fd.append("invoiceReason", $("#ccInvoiceReason").value.trim() || "Not provided");
  readDom();
  fd.append("calcFx", String((job && job.params && job.params.fx) || ""));
  fd.append("calcCurrency", invoiceCurrencyCode());
  fd.append("calcFxUsd", String((job && job.params && (job.params.fx_usd || job.params.fx)) || ""));
  fd.append("sourcePerUsd", String((job && job.params && job.params.source_per_usd) || ""));
  try { cc = await post("/api/crosscheck", fd); paintCC(); advisePrices("cross"); $("#ccStatus").textContent = "Checked " + cc.file + " (" + cc.source.toUpperCase() + ")."; }
  catch (e) { $("#ccStatus").textContent = e.message; }
};
const LVL = {error: "ERROR", warn: "CHECK", info: "NOTE", ok: "OK"};
function paintCC() {
  const r = cc; $("#ccOut").classList.remove("hidden");
  const scan = $("#ccScanner");
  if (scan) {
    const items = r.scanner_risk || [];
    const notes = r.check_notes || [];
    scan.classList.toggle("hidden", !items.length && !notes.length);
    scan.innerHTML = (items.length || notes.length) ? `<div class="verdict warn"><b>Cross Check notes</b>${notes.length ? `<ul>${notes.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${items.length ? `<p><b>SCANNER RISK</b> These scanner-sensitive items are on the Original PL or Invoice and are not on the ACD sheet. A customs scanner check can pick out this kind of item.</p><ul>${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>` : "";
  }
  const lv = (r.fx_flags || []).some(f => f.level === "error") ? "bad" : (r.headline_level || (r.all_match ? "ok" : "bad"));
  const v = $("#ccVerdict"); v.className = "verdict " + lv;
  const icon = {ok: "✔", warn: "⚠", bad: "✖", info: "ℹ"}[lv] || "";
  const fxBad = (r.fx_flags || []).some(f => f.level === "error");
  const hl = fxBad ? ((r.fx_flags[0] && r.fx_flags[0].msg) || r.headline || r.verdict) : (r.headline || r.verdict), cut = hl.indexOf(". ");
  const hHead = cut > 0 && hl.length > 110 ? hl.slice(0, cut + 1) : hl, hRest = cut > 0 && hl.length > 110 ? hl.slice(cut + 2) : "";
  v.innerHTML = `${icon} ${esc(hHead)}${hRest ? `<div class="vdetail">${esc(hRest)}</div>` : ""}<small>Arithmetic check: ${esc(r.verdict)} · sheet total KES ${f2(r.sheet_total || 0)} · recalculated with the sheet's own rates KES ${f2(r.app_total)}` +
    (r.rates ? ` · <b>corrected with the expected rates KES ${f2(r.rates.corrected_total)} (difference ${r.rates.difference > 0 ? "+" : ""}${f2(r.rates.difference)})</b>` : "") + "</small>";
  paintCCRates();
  $("#ccPdf").href = `/api/customs/engine/crosscheck/${r.id}/export?fmt=pdf`; $("#ccXlsx").href = `/api/customs/engine/crosscheck/${r.id}/export?fmt=xlsx`;
  const p = r.params;
  $("#ccNotes").innerHTML = `<p class="hint">Read from the sheet: FX ${p.fx} · freight USD ${f2(p.freight)} · VAT ${+(p.vat * 100).toFixed(4)}% · IDF/RDL ${+(p.idf * 100).toFixed(4)}% · spec ${p.global_spec} USD/t · MSS ${p.mss} USD/t` +
    Object.entries(r.header).filter(([k, x]) => x).map(([k, x]) => ` · ${esc(k.replace("_", " "))}: ${esc(x)}`).join("") + "</p>" +
    [...r.notes, ...(r.sheet_reason ? [r.sheet_reason] : [])].map(n => `<p class="cm info">${esc(n)}</p>`).join("");
  $("#ccTotals").innerHTML = "<tr><th>Cell</th><th>Item</th><th>On the sheet</th><th>Duty Calculator</th><th>Difference</th><th></th></tr>" +
    r.totals.map(t => `<tr class="${t.ok ? "" : "diff"}"><td>${esc(t.where)}</td><td>${esc(t.label)}</td><td class="n">${f2(t.sheet)}</td><td class="n">${f2(t.app)}</td><td class="n">${t.ok && Math.abs(t.diff) < 0.005 ? "0.00" : (t.diff > 0 ? "+" : "") + f2(t.diff)}</td><td>${t.ok ? "Match" : "<b>DIFFERENT</b>"}</td></tr>`).join("");
  paintCCLines();
  const rows = [...r.unreadable.map(u => `<p class="cm error"><span class="lvl">NOT READ</span>${u.no ? "Row " + u.no + ": " : ""}${esc(u.why)}${u.text ? " — <code>" + esc(u.text.slice(0, 140)) + "</code>" : ""}</p>`),
    ...r.typed_other.map(t => `<p class="cm warn"><span class="lvl">TYPED OVER</span>${esc(t)} is a typed number, not the template formula.</p>`),
    ...r.notes_rows.map(n => `<p class="cm info"><span class="lvl">NOTE</span>${n.no ? "Row " + n.no + ": " : ""}${esc(n.text)}</p>`)];
  $("#ccRows").innerHTML = rows.length ? "<h4>Rows and notes</h4>" + rows.join("") : "";
  const fxFlags = r.fx_flags || [];
  $("#ccFlags").innerHTML = (fxFlags.length ? `<div id="ccFxFlags">${fxFlags.map(f => `<div class="cm ${f.level === "error" ? "error" : "warn"}"><span class="lvl">FX</span>${esc(f.msg)}</div>`).join("")}</div>` : "") +
    (r.flags.length ? r.flags.map(f => `<div class="cm ${f.level === "ok" ? "ok" : f.level}"><span class="lvl">${LVL[f.level] || f.level}</span>${esc(f.msg)}${f.suggestion ? `<div class="hint">${esc(f.suggestion)}</div>` : ""}</div>`).join("") : (fxFlags.length ? "" : "<p class='hint'>No HS, rate or freight issues found.</p>"));
}
function paintCCRates() {
  const R = cc.rates, el = $("#ccRates");
  if (!R) { el.innerHTML = ""; return; }
  const cls = R.n_wrong ? "" : (R.n_check ? "warn" : "ok");
  const tag = {wrong: "WRONG RATE", check: "TO CONFIRM", ok: "OK"};
  const pc = x => x === null || x === undefined ? "" : esc(x);
  let h = `<div class="ratesbox ${cls}"><h4>Rates check – sheet rates vs the Duty Calculator's expected rate for each HS code</h4>` +
    `<div class="hint">The arithmetic check above only re-does the sheet's maths with the sheet's own rates. Here every line's rates are compared with the current-rates list (EAC Gazette stays / Finance Act), the EAC CET 2022 book and past ACD sheets, and the sheet is recalculated with the expected rates (same FX, freight, weights and values). Nothing on the uploaded sheet is changed.</div>` +
    `<div class="big">${R.n_wrong ? `✖ ${R.n_wrong} line(s) with a WRONG RATE` : (R.n_check ? `⚠ ${R.n_check} rate(s) TO CONFIRM` : "✔ every line uses the expected rate")} · sheet KES ${f2(R.sheet_total)} → corrected KES ${f2(R.corrected_total)} · difference ${R.difference > 0 ? "+" : ""}${f2(R.difference)}</div>` +
    `<table class="cc" id="ccRatesTable"><tr><th>Line</th><th>Description</th><th>HS</th><th>Result</th><th>Import duty<br><small>sheet → expected</small></th><th>Excise<br><small>sheet → expected</small></th><th>Line taxes on the sheet (KES)</th><th>Corrected (KES)</th><th>Difference</th><th>Expected rate from</th></tr>`;
  for (const x of R.rows) {
    const dBad = x.duty_ok === false, eBad = x.exc_ok === false;
    h += `<tr class="${x.hs_warning ? "check" : (x.level === "ok" ? "" : x.level)}"><td>${x.line}</td><td>${esc(x.desc.slice(0, 40))}${x.spec_item ? " <small>(specific-duty item)</small>" : ""}</td><td>${esc(x.hs)}</td>` +
      `<td><span class="tag ${x.level}">${tag[x.level]}</span>${x.hs_warning ? ` <span class="tag check">CHECK HS</span><div class="hint">${esc(x.hs_warning)}</div>` : ""}</td>` +
      `<td class="${dBad ? "bad" : ""}">${esc(x.sheet_duty_text)}${x.exp_duty_text ? (dBad ? ` → <b>${esc(x.exp_duty_text)}</b>` : " ✔") : " (no expected rate)"}</td>` +
      `<td class="${eBad ? "bad" : ""}">${esc(x.sheet_exc_text)}${x.exp_exc_text ? (eBad ? ` → <b>${esc(x.exp_exc_text)}</b>` : " ✔") : ""}</td>` +
      `<td class="n">${f2(x.sheet_total)}</td><td class="n">${f2(x.exp_total)}</td><td class="n ${Math.abs(x.diff) > 0.5 ? "bad" : ""}">${x.diff > 0 ? "+" : ""}${f2(x.diff)}</td>` +
      `<td><small>${pc(x.duty_src)}${x.exc_src ? "<br>Excise: " + pc(x.exc_src) : ""}</small></td></tr>`;
  }
  const C = R.corrected_totals, S = R.sheet_totals;
  h += `<tr><td colspan="6"><b>TOTAL</b> <small>(import duty ${f2(S.duty)} → ${f2(C.duty)} · excise ${f2(S.excise)} → ${f2(C.excise)} · VAT ${f2(S.vat)} → ${f2(C.vat)} · IDF/RDL ${f2(C.idf)} · MSS ${f2(C.mss)})</small></td><td class="n"><b>${f2(R.sheet_total)}</b></td><td class="n"><b>${f2(R.corrected_total)}</b></td><td class="n"><b>${R.difference > 0 ? "+" : ""}${f2(R.difference)}</b></td><td></td></tr></table>`;
  if (R.fx_note) h += `<p class="cm warn"><span class="lvl">FX</span>${esc(R.fx_note.text)}</p>`;
  el.innerHTML = h + "</div>";
}
function paintCCLines() {
  const r = cc, all = $("#ccAll").checked;
  const cols = r.lines.length ? r.lines[0].cells.map(c => c.key) : [];
  const lab = {}; r.lines.forEach(l => l.cells.forEach(c => lab[c.key] = c.col + " " + c.label));
  const show = all ? cols : ["cv_kes", "duty", "excise", "vat", "idf", "total"].filter(k => cols.includes(k));
  let h = "<tr><th>Line</th><th>Description</th><th>HS</th><th>Result</th>" + show.map(k => `<th>${esc(lab[k])}<br><small>sheet / app</small></th>`).join("") + "<th>Likely reason</th></tr>";
  for (const l of r.lines) {
    const st = {match: "Match", different: "<b>DIFFERENT</b>", unreadable: "<b>NOT READ</b>", inputs_only: "inputs only"}[l.status];
    const extra = l.cells.filter(c => (!c.ok || c.typed) && !show.includes(c.key));
    h += `<tr class="${l.status === "match" ? "" : "diff"}"><td>${l.no}</td><td>${esc((l.desc || "").slice(0, 40))}</td><td>${esc(l.hs || "")}</td><td>${st}</td>` +
      show.map(k => { const c = l.cells.find(x => x.key === k); if (!c) return "<td></td>";
        return `<td class="n ${c.ok ? "" : "bad"}${c.typed ? " typed" : ""}" title="${c.typed ? "typed number, not a formula" : ""}">${f2(c.sheet)}${c.ok ? "" : `<br>${f2(c.app)}<br><small>${c.diff > 0 ? "+" : ""}${f2(c.diff)}</small>`}</td>`; }).join("") +
      `<td class="reason">${esc(l.reason || l.typed_note || "")}${extra.length ? "<br><small>" + extra.map(c => `${esc(c.col)} ${esc(c.label)}: sheet ${f2(c.sheet)}, app ${f2(c.app)}${c.typed ? " (typed)" : ""}`).join("; ") + "</small>" : ""}</td></tr>`;
  }
  $("#ccLines").innerHTML = h;
}
$("#ccAll").onchange = () => cc && paintCCLines();
$("#ccCopy").onclick = async () => {
  if (!cc) return;
  if (!confirm("Copy this sheet's inputs into the workings screen EXACTLY as uploaded (same HS codes, rates and values; nothing is corrected)?\n\nThe workings use the template formulas, so typed-over cells on the uploaded sheet are not copied. The current workings on screen will be replaced.")) return;
  const j = await api(`/api/crosscheck/${cc.id}/job`);
  job = {header: j.header || {}, params: j.params, lines: j.lines.map(l => Object.assign(blankLine(), l)), confirmations: {}, note: j.note || "", pl_total_gw: null};
  loadForm(); renderGrid(); scheduleCalc(0); window.scrollTo({top: 0, behavior: "smooth"}); toast("Copied exactly as uploaded – nothing was changed.");
};
$("#ratesSave").onclick = async () => {
  const r40 = parseNum($("#rate40").value), r20 = parseNum($("#rate20").value);
  if (!(r40 > 0 && r20 > 0)) { toast("Enter both freight rates (USD)."); return; }
  try { const r = await post("/api/settings", {freight_rate_40: r40, freight_rate_20: r20}); showRates(r.freight_rates); toast("Freight rates saved on the host."); scheduleCalc(0); }
  catch (e) { toast("Could not save: " + e.message); }
};
$$("[data-close]").forEach(b => b.onclick = () => b.closest(".overlay").classList.add("hidden"));
window.addEventListener("online", pollNet); window.addEventListener("offline", pollNet);
boot();

// ---------- current rates (DATA\\current_rates.json; edit on the host PC only)
let curData = null;
const pc = v => (v === undefined || v === null || v === "") ? "" : +(v * 100).toFixed(4);
const nb = v => (v === undefined || v === null || v === "") ? "" : v;
function curRow(e) {
  const ro = curData && !curData.can_edit ? " disabled" : "";
  return `<tr data-id="${esc(e.id || "")}" class="${e.confirm ? "ayg" : ""}">
  <td class="h"><textarea data-f="hs"${ro}>${esc((e.hs || []).join(", "))}</textarea></td>
  <td class="d"><textarea data-f="desc"${ro}>${esc(e.desc || "")}</textarea></td>
  <td class="p"><input data-f="duty" value="${pc(e.duty)}"${ro}></td>
  <td class="p"><input data-f="spec" value="${nb(e.spec)}"${ro}></td>
  <td class="p"><input data-f="exc_rate" value="${pc(e.exc_rate)}"${ro}></td>
  <td class="p"><input data-f="exc_amt" value="${nb(e.exc_amt)}"${ro}></td>
  <td><select data-f="basis"${ro}><option value="kg"${String(e.basis || "kg").trim().toLowerCase() === "unit" ? "" : " selected"}>kg</option><option value="unit"${String(e.basis || "").trim().toLowerCase() === "unit" ? " selected" : ""}>UNIT</option></select></td>
  <td class="p"><input data-f="vat" value="${pc(e.vat)}"${ro}></td>
  <td class="q"><label><input type="checkbox" data-f="sqm_on"${e.sqm ? " checked" : ""}${ro}> SQM check</label><input data-f="sqm_label" placeholder="Label (Tiles)" value="${esc((e.sqm || {}).label || "")}"${ro}><input data-f="sqm_duty" placeholder="ID e.g. USD 3" value="${esc((e.sqm || {}).duty || "")}"${ro}><input data-f="sqm_excise" placeholder="Excise e.g. USD 400" value="${esc((e.sqm || {}).excise || "")}"${ro}></td>
  <td class="s"><textarea data-f="source" placeholder="Source (gazette / Finance Act / KRA notice)"${ro}>${esc(e.source || "")}</textarea><textarea data-f="note" placeholder="Note"${ro}>${esc(e.note || "")}</textarea>${(e.effective || e.expires) ? `<small class="hint">in force ${esc(e.effective || "…")} → ${esc(e.expires || "until changed")}</small>` : ""}</td>
  <td><input type="checkbox" data-f="confirm"${e.confirm ? " checked" : ""}${ro}></td>
  <td>${ro ? "" : '<button class="curDel" title="Delete">✕</button>'}</td></tr>`;
}
async function openCur() {
  curData = await api("/api/current_rates");
  $("#curVer").textContent = curData.version ? `(list of ${curData.version}, ${curData.entries.length} entries)` : "";
  const ord = [...curData.entries].sort((a, b) => (b.confirm ? 1 : 0) - (a.confirm ? 1 : 0));
  $("#curTable tbody").innerHTML = ord.map(curRow).join(""); $("#curFind").value = ""; curFilter();
  $("#curAdd").classList.toggle("hidden", !curData.can_edit); $("#curSave").classList.toggle("hidden", !curData.can_edit);
  $("#curMsg").textContent = curData.can_edit ? "" : "View only: change current rates on the host PC.";
  $("#curPath").textContent = "File: " + curData.path + "   (blank % = this entry does not set it; 0 = rate is 0%). Yellow rows = per AYG / needs confirmation.";
  $("#curDlg").classList.remove("hidden");
}
$("#curBtn").onclick = openCur;
function curFilter() {
  const q = $("#curFind").value.trim().toLowerCase().replace(/\./g, ""); let n = 0;
  $$("#curTable tbody tr").forEach(tr => {
    const txt = [...tr.querySelectorAll("textarea,input")].map(x => x.value).join(" ").toLowerCase().replace(/\./g, "");
    const hs = tr.querySelector('[data-f="hs"]').value.replace(/\D+/g, " ").trim().split(" ");
    const show = !q || (/^\d+$/.test(q) ? hs.some(c => c && (q.startsWith(c) || c.startsWith(q))) : txt.includes(q));
    tr.classList.toggle("hidden", !show); if (show) n++;
  });
  $("#curCount").textContent = q ? `${n} matching` : "";
}
$("#curFind").addEventListener("input", curFilter);
$("#curAdd").onclick = () => { $("#curTable tbody").insertAdjacentHTML("afterbegin", curRow({ hs: [], basis: "kg" })); $("#curTable tbody textarea").focus(); };
$("#curTable").addEventListener("click", e => { if (e.target.classList.contains("curDel")) e.target.closest("tr").remove(); });
$("#curSave").onclick = async () => {
  const rows = $$("#curTable tbody tr").map(tr => {
    const g = f => tr.querySelector(`[data-f="${f}"]`), v = f => g(f).value.trim();
    const p = f => v(f) === "" ? null : (+v(f)) / 100, n = f => v(f) === "" ? null : +v(f);
    const e = { id: tr.dataset.id, hs: v("hs"), desc: v("desc"), duty: p("duty"), spec: n("spec"), exc_rate: p("exc_rate"),
      exc_amt: n("exc_amt"), basis: v("basis"), vat: p("vat"), source: v("source"), note: v("note"), confirm: g("confirm").checked };
    if (g("sqm_on").checked) e.sqm = { label: v("sqm_label"), duty: v("sqm_duty"), excise: v("sqm_excise") };
    // keep the fields the screen does not show (dates, exclusions, CET-rate condition)
    const old = curData.entries.find(x => x.id === e.id);
    if (old) { e.effective = old.effective; e.expires = old.expires; e.exclude = old.exclude; e.only_if_cet = old.only_if_cet; }
    return e;
  });
  const bad = rows.find(r => [r.duty, r.exc_rate, r.vat].some(x => x !== null && (isNaN(x) || x < 0 || x > 1)) || [r.spec, r.exc_amt].some(x => x !== null && isNaN(x)));
  if (bad) { $("#curMsg").textContent = "Check the numbers on the row for " + (bad.hs || "(no HS)") + ": percentages 0–100."; return; }
  let r;
  try { r = await post("/api/current_rates", { entries: rows }); } catch (err) { $("#curMsg").textContent = err.message; return; }
  curData.entries = r.entries; $("#curTable tbody").innerHTML = curData.entries.map(curRow).join("");
  $("#curMsg").textContent = `Saved ${r.entries.length} entries.`;
  scheduleCalc(0);
};
