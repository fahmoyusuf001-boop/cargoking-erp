"use strict";
// Loose Cargo tab (v1.3.0) – a separate screen; it shares only the login and the look with the duty calculator.
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const f0 = v => (v === null || v === undefined || v === "" || isNaN(v)) ? "" : Number(v).toLocaleString("en-US", {maximumFractionDigits: 0});
const f2 = v => (v === null || v === undefined || v === "" || isNaN(v)) ? "" : Number(v).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const f3 = v => (v === null || v === undefined || v === "" || isNaN(v)) ? "" : Number(v).toLocaleString("en-US", {minimumFractionDigits: 3, maximumFractionDigits: 3});
const isF = v => typeof v === "string" && v.trim().startsWith("=");
const KEY = "dutycalc.loose";
let job = null, last = null, rates = null, timer = null, seq = 0, fErrs = {};
const HEAD_NUM = ["fx", "extra_km", "vehicles", "extra_manual", "loose_trucks", "loose_override", "facilitation", "fuel"];
const LINE_NUM = ["units", "gw", "cbm", "l", "w", "h", "override"];
const REF = {units: "QTY", gw: "GW", cbm: "CBM", l: "L", w: "W", h: "H", tonnes: "TONNES"};
const TIP = "Type a number, or a formula starting with = (e.g. =3.6*QTY, =L*W*H*QTY). Names: QTY, GW, TONNES, CBM, L, W, H, FX. While typing a formula, click a cell on the same line to insert it. Enter commits.";

function toast(m, ms = 2600) { const t = $("#toast"); t.textContent = m; t.classList.remove("hidden"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), ms); }
function parseNum(v) {
  const t = String(v ?? "").replace(/[\s\u00a0,]/g, "").replace(/kes|usd|ksh|kgs?|cbm|m3/gi, "");
  if (t === "") return null;
  const n = Number(t); return isNaN(n) ? NaN : n;
}
async function api(path, opts = {}) {
  if (path.startsWith("/api/")) path = "/api/customs/engine" + path.slice(4);
  const r = await fetch(path, Object.assign({headers: opts.body && !(opts.body instanceof FormData) ? {"Content-Type": "application/json"} : {}}, opts));
  if (r.status === 401) { showLogin(); throw new Error("login"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const post = (p, b) => api(p, {method: "POST", body: b instanceof FormData ? b : JSON.stringify(b)});

// ---------------- login (same PIN as the duty calculator)
function showLogin(setup) {
  $("#login").classList.remove("hidden");
  $("#loginMsg").textContent = setup ? "First start: choose an office PIN (at least 4 characters)." : "Enter the office PIN.";
  $("#loginBtn").textContent = setup ? "Set PIN" : "Open"; $("#login").dataset.setup = setup ? "1" : "";
  setTimeout(() => { const a = document.activeElement; if (!a || a === document.body) $("#pin").focus(); }, 50);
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

// ---------------- job
const blankLine = () => ({desc: "", type: "", units: null, gw: null, cbm: null, l: null, w: null, h: null, override: null});
function freshJob() {
  return {header: {client: "", bl: "", date: "", quote_no: "", description: "", default_type: "Loose Package", fx: rates ? rates.fx : 130, destination: "Nairobi"},
          lines: [blankLine()], others: [], mach: {rows: [], cargo_type: "used_machinery", freight: null, usd_kg: null}};
}
function persist() { localStorage.setItem(KEY, JSON.stringify(job)); }
function schedule(ms = 300) { clearTimeout(timer); timer = setTimeout(runCalc, ms); }

// formula helpers (same behaviour as the duty screens: value when not focused, formula while editing, red when it cannot be calculated)
function fStore(el) {
  if (el.dataset.h) { job.header_f = job.header_f || {}; return [job.header_f, el.dataset.h]; }
  if (el.dataset.o !== undefined) { const o = job.others[+el.dataset.o]; o._f = o._f || {}; return [o._f, "amount"]; }
  const l = job.lines[+el.dataset.i]; l._f = l._f || {}; return [l._f, el.dataset.k];
}
function fKey(el) { return el.dataset.h ? "header::" + el.dataset.h : el.dataset.o !== undefined ? "other:" + el.dataset.o + ":amount" : "line:" + el.dataset.i + ":" + el.dataset.k; }
function fVal(el) { if (el.dataset.h) return job.header[el.dataset.h]; if (el.dataset.o !== undefined) return (job.others[+el.dataset.o] || {}).amount; const l = job.lines[+el.dataset.i]; return l ? l[el.dataset.k] : null; }
function showVal(v) { return (v === null || v === undefined || v === "") ? "" : String(+Number(v).toFixed(6)); }
function mark(el) {
  const f = el.dataset.formula, err = f !== undefined && fErrs[fKey(el)];
  el.classList.toggle("fx", f !== undefined); el.classList.toggle("fx-err", !!err);
  el.title = f !== undefined ? "Formula: " + f + (err ? "  –  ERROR: " + err : "  (click to edit)") : TIP;
}
function showComputed(el) {
  if (el.dataset.formula === undefined) return;
  if (fErrs[fKey(el)]) { el.value = el.dataset.formula; return; }
  if (el.dataset.rf !== el.dataset.formula) { el.value = "…"; return; }
  el.value = showVal(fVal(el));
}
// read one number box into the job (formula kept as typed)
function readNum(el) {
  const [store, k] = fStore(el);
  let raw = el.dataset.formula !== undefined ? el.dataset.formula : el.value;
  if (/^\s*0+\s*=/.test(raw)) { raw = raw.replace(/^\s*0+\s*/, ""); el.value = raw; }
  const tgt = el.dataset.h ? job.header : el.dataset.o !== undefined ? job.others[+el.dataset.o] : job.lines[+el.dataset.i];
  if (isF(raw)) { if (store[k] !== raw) { store[k] = raw; el.dataset.rf = ""; } el.dataset.formula = raw; }
  else {
    delete store[k]; delete el.dataset.formula; delete el.dataset.rf;
    const n = parseNum(raw);
    tgt[k] = (n === null) ? null : n;
    el.classList.toggle("bad", Number.isNaN(n));
  }
  mark(el);
}
function readDom() {
  $$("[data-h]").forEach(el => { if (el.classList.contains("num")) readNum(el); else job.header[el.dataset.h] = el.value; });
  $$("#lgrid [data-i][data-k]").forEach(el => {
    const l = job.lines[+el.dataset.i]; if (!l) return;
    if (el.classList.contains("num")) readNum(el); else l[el.dataset.k] = el.value;
  });
  $$("#lOthers [data-oi]").forEach(el => {
    const o = job.others[+el.dataset.oi]; if (!o) return;
    const k = el.dataset.ok; o[k] = el.type === "checkbox" ? el.checked : el.value;
  });
  $$("#lOthers input.num[data-o]").forEach(readNum);
  readMach();
  if (job.header_f && !Object.keys(job.header_f).length) delete job.header_f;
  job.lines.forEach(l => { if (l._f && !Object.keys(l._f).length) delete l._f; });
  job.others.forEach(o => { if (o._f && !Object.keys(o._f).length) delete o._f; });
}

// ---------------- rendering
function numCell(i, k, l, w) {
  const f = l._f && l._f[k];
  const v = f ? (fErrs["line:" + i + ":" + k] ? f : showVal(l[k])) : showVal(l[k]);
  const ck = l.chk && l.chk.includes(k) ? " chk" : "";
  return `<td class="in${ck}" id="c_${k}${i}"${ck ? ' title="Hard to read in the picture – check this value"' : ""}><input class="num${f ? " fx" : ""}" type="text" inputmode="decimal" autocomplete="off" data-i="${i}" data-k="${k}" value="${esc(v)}"` +
    (f ? ` data-formula="${esc(f)}" data-rf="${esc(f)}"` : "") + ` title="${esc(f ? "Formula: " + f : TIP)}"${w ? ` style="width:${w}px"` : ""}></td>`;
}
const COLS = ["", "#", "Description", "Type", "Units / pcs", "Gross weight (kg)", "Gross tonnes", "CBM", "Chargeable (FT)", "Length (m)", "Width (m)", "Height (m)",
  "Weight / unit (t)", "Machinery tier", "Tier rate / unit (KES)", "Override rate / unit (KES)", "Transport KES (excl VAT)", "Status / flag"];
function renderGrid() {
  const head = "<tr>" + COLS.map((t, c) => `<th>${c === 0 ? '<input type="checkbox" id="lSelAll">' : t}</th>`).join("") + "</tr>";
  const rows = job.lines.map((l, i) => `<tr data-row="${i}"><td><input type="checkbox" class="lsel" data-s="${i}"></td><td>${i + 1}</td>
    <td class="in desc${l.chk && l.chk.includes("desc") ? " chk" : ""}" id="c_desc${i}"><input data-i="${i}" data-k="desc" value="${esc(l.desc)}"></td>
    <td class="in"><select data-i="${i}" data-k="type"><option value="" ${!l.type ? "selected" : ""}>(default)</option><option ${l.type === "Machinery" ? "selected" : ""}>Machinery</option><option ${l.type === "Loose Package" ? "selected" : ""}>Loose Package</option></select></td>
    ${numCell(i, "units", l)}${numCell(i, "gw", l)}<td class="calc" id="tonnes${i}"></td>${numCell(i, "cbm", l)}<td class="calc" id="charg${i}"></td>
    ${numCell(i, "l", l)}${numCell(i, "w", l)}${numCell(i, "h", l)}<td class="calc" id="wpu${i}"></td><td class="calc" id="tier${i}"></td><td class="calc" id="trate${i}"></td>
    ${numCell(i, "override", l)}<td class="calc" id="trans${i}"></td><td class="flag" id="flag${i}"></td></tr>`).join("");
  const tot = `<tr class="tot"><td></td><td colspan="3">TOTALS</td><td id="t_units"></td><td id="t_gw"></td><td id="t_tonnes"></td><td id="t_cbm"></td><td id="t_charg"></td><td colspan="7"></td><td id="t_trans"></td><td></td></tr>`;
  $("#lgrid").innerHTML = "<thead>" + head + "</thead><tbody>" + rows + tot + "</tbody>";
  $("#lSelAll").onchange = e => $$(".lsel").forEach(c => c.checked = e.target.checked);
  $$("#lgrid input.num").forEach(mark);
  if (last) paint(last);
}
function renderOthers() {
  $("#lOthers").innerHTML = job.others.length ? "<tr><th>Charge</th><th>Amount</th><th>Currency</th><th>VAT?</th><th></th></tr>" + job.others.map((o, i) => {
    const f = o._f && o._f.amount;
    return `<tr><td><input class="nm" data-oi="${i}" data-ok="name" value="${esc(o.name)}" placeholder="e.g. Escort / permit / storage"></td>
    <td><input class="num${f ? " fx" : ""}" data-o="${i}" type="text" inputmode="decimal" autocomplete="off" value="${esc(f ? showVal(o.amount) : showVal(o.amount))}"${f ? ` data-formula="${esc(f)}" data-rf="${esc(f)}"` : ""} title="${esc(TIP)}"></td>
    <td><select data-oi="${i}" data-ok="cur"><option ${o.cur !== "USD" ? "selected" : ""}>KES</option><option ${o.cur === "USD" ? "selected" : ""}>USD</option></select></td>
    <td><input type="checkbox" data-oi="${i}" data-ok="vat" ${o.vat ? "checked" : ""}> +VAT</td>
    <td><button data-odel="${i}" title="Remove this charge">✕</button></td></tr>`;
  }).join("") : `<tr><td class="hint">No other charges. Use “+ Add charge” for escort, permits, storage, etc.</td></tr>`;
  $$("#lOthers input.num").forEach(mark);
}
function loadForm() {
  $$("[data-h]").forEach(el => {
    const k = el.dataset.h, f = (job.header_f || {})[k];
    delete el.dataset.formula; delete el.dataset.rf;
    if (f) { el.dataset.formula = f; el.dataset.rf = f; el.value = showVal(job.header[k]); }
    else el.value = el.classList.contains("num") ? showVal(job.header[k]) : (job.header[k] ?? "");
    if (el.classList.contains("num")) mark(el);
  });
  if (!$("[data-h=default_type]").value) $("[data-h=default_type]").value = "Loose Package";
  renderGrid(); renderOthers(); renderMach();
}
function paint(r) {
  last = r;
  r.lines.forEach((x, i) => {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set("tonnes" + i, x.tonnes === null ? "" : f3(x.tonnes)); set("charg" + i, x.chargeable === null ? "" : f3(x.chargeable));
    set("wpu" + i, x.wpu === null ? "" : f3(x.wpu)); set("tier" + i, x.tier); set("trate" + i, x.tier_rate ? f0(x.tier_rate) : "");
    set("trans" + i, x.transport ? f2(x.transport) : "");
    const fl = document.getElementById("flag" + i); if (fl) { fl.textContent = x.flag; fl.className = "flag " + (x.level || ""); }
    const l = job.lines[i] || {}, typ = x.type;
    [["gw", /weight/i], ["cbm", /CBM/]].forEach(([k, re]) => { const td = document.getElementById("c_" + k + i); if (td) td.classList.toggle("miss", x.level === "error" && re.test(x.flag) && !l[k]); });
    if (typ === "Machinery") ["units", "l", "w", "h"].forEach(k => { const td = document.getElementById("c_" + k + i); if (td) td.classList.toggle("miss", x.tier === "MISSING DATA" && !l[k]); });
    else ["units", "l", "w", "h"].forEach(k => { const td = document.getElementById("c_" + k + i); if (td) td.classList.remove("miss"); });
  });
  const s = r.sums;
  const st = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  st("t_units", f0(s.units)); st("t_gw", f2(s.gw)); st("t_tonnes", f3(s.tonnes)); st("t_cbm", f3(s.cbm)); st("t_charg", f3(s.chargeable)); st("t_trans", f2(s.transport));
  $("#lTotals").innerHTML = [["Total CBM", f3(s.cbm), "m³"], ["Total gross weight", f2(s.gw), "kg"], ["Total gross tonnes", f3(s.tonnes), "t"],
    ["Chargeable (freight tonnes)", f3(s.chargeable), "higher of t / CBM per line"], ["Pieces / units", f0(s.units), ""]]
    .map(([a, b, c]) => `<div class="t"><span>${a}</span><b>${b}</b><span>${c}</span></div>`).join("");
  $("#lSummary").innerHTML = "<tr><th>Charge</th><th>Basis</th><th>Qty</th><th>Rate</th><th>Cur.</th><th>USD</th><th>KES excl VAT</th><th>VAT KES</th><th>Total KES</th><th>Flag</th></tr>" +
    r.summary.map(x => `<tr class="${x.flag ? "flagged" : ""} ${x.custom ? "custom" : ""}"><td class="nm">${esc(x.name)}</td><td class="nm hint">${esc(x.basis)}</td><td>${x.qty === null ? "" : f3(x.qty)}</td>
      <td>${x.rate === null || x.rate === undefined ? "" : f2(x.rate)}</td><td>${esc(x.cur || "")}</td><td>${f2(x.usd)}</td><td>${f2(x.kes)}</td><td>${x.vat ? f2(x.vat_kes) : "–"}</td><td><b>${f2(x.total)}</b></td><td class="fl">${esc(x.flag)}</td></tr>`).join("") +
    `<tr class="tot"><td colspan="5">TOTAL</td><td>${f2(r.totals.usd)}</td><td>${f2(r.totals.kes)}</td><td>${f2(r.totals.vat_kes)}</td><td id="lTotal">${f2(r.totals.total)}</td><td></td></tr>`;
  $("#lGrand").innerHTML = `GRAND TOTAL KES ${f2(r.grand_kes)} <span class="hint">(incl VAT) · USD ${f2(r.grand_usd)}</span><div class="st ${r.flags.length ? "bad" : "good"}">${esc(r.status)}</div>`;
  $("#lFlags").innerHTML = r.flags.length ? r.flags.map(f => `<div>• ${esc(f)}</div>`).join("") : '<span class="hint">None.</span>';
  paintMach(r.mach);
}
function applyResolved(r) {
  fErrs = {};
  (r.errors || []).forEach(e => { fErrs[e.where === "header" ? "header::" + e.k : e.where === "other" ? "other:" + e.i + ":amount" : "line:" + e.i + ":" + e.k] = e.msg; });
  const rv = r.resolved || {};
  for (const [k, v] of Object.entries(rv.header || {})) if ((job.header_f || {})[k]) job.header[k] = v;
  (rv.lines || []).forEach((o, i) => { const l = job.lines[i]; if (l && l._f) for (const [k, v] of Object.entries(o)) if (l._f[k]) l[k] = v; });
  (rv.others || []).forEach((o, i) => { const x = job.others[i]; if (x && x._f && x._f.amount && "amount" in o) x.amount = o.amount; });
  $$("input.num").forEach(el => { if (el.dataset.formula !== undefined) { el.dataset.rf = el.dataset.formula; if (el !== document.activeElement) showComputed(el); } mark(el); });
}
async function runCalc() {
  if (!job) return;
  readDom();
  const my = ++seq;
  try {
    const r = await post("/api/loose/calc", {job});
    if (my !== seq) return;
    applyResolved(r); persist(); paint(r);
    if (job._mfill) { delete job._mfill; if (!machInit().rows.length) machFill(true); }
    $("#lState").textContent = "";
  } catch (e) { if (e.message !== "login") $("#lState").textContent = "Calculation failed: " + e.message; }
}

// ---------------- events
document.addEventListener("input", e => {
  const t = e.target;
  // a highlighted (hard-to-read) cell counts as checked once it is edited
  if (t.dataset && t.dataset.i !== undefined && t.dataset.k && t.closest("#lgrid")) {
    const l = job.lines[+t.dataset.i], td = t.closest("td");
    if (l && l.chk && l.chk.includes(t.dataset.k)) { l.chk = l.chk.filter(x => x !== t.dataset.k); if (td) td.classList.remove("chk"); ocrCount(); }
  }
  if (t.classList && t.classList.contains("num")) {
    if (/^\s*0+\s*=/.test(t.value)) t.value = t.value.replace(/^\s*0+\s*/, "");
    if (isF(t.value)) { if (t.dataset.formula !== t.value && t.dataset.rf === undefined) t.dataset.rf = ""; t.dataset.formula = t.value; }
    else { delete t.dataset.formula; delete t.dataset.rf; }
    mark(t);
  }
  if (t.closest && t.closest("main")) schedule(t.classList && t.classList.contains("num") ? 350 : 500);
}, true);
document.addEventListener("change", e => { if (e.target.closest && e.target.closest("main")) schedule(0); }, true);
document.addEventListener("focusin", e => {
  const t = e.target; if (!t.classList || !t.classList.contains("num")) return;
  if (t.dataset.formula !== undefined) t.value = t.dataset.formula;
  else if (t.value === "0") { t.select(); t._keepSel = true; }
}, true);
document.addEventListener("mouseup", e => { const t = e.target; if (t._keepSel) { t._keepSel = false; e.preventDefault(); t.select(); } }, true);
document.addEventListener("focusout", e => {
  const t = e.target; clearRefs();
  if (t.classList && t.classList.contains("num")) { readNum(t); showComputed(t); schedule(0); }
}, true);
function nextCell(t, back) {
  if (t.dataset.i !== undefined) {
    const n = $(`#lgrid input[data-i="${+t.dataset.i + (back ? -1 : 1)}"][data-k="${t.dataset.k}"]`); if (n) return n;
    const row = $$(`#lgrid tr[data-row="${t.dataset.i}"] input.num`); return row[row.indexOf(t) + (back ? -1 : 1)] || null;
  }
  const all = $$("main input.num").filter(x => x.offsetParent !== null); return all[all.indexOf(t) + (back ? -1 : 1)] || null;
}
document.addEventListener("keydown", e => {
  const t = e.target;
  if (t._ref && e.key !== "Enter") t._ref = null;
  if (e.key !== "Enter" || e.isComposing || !t.classList || !t.classList.contains("num")) return;
  e.preventDefault(); t._ref = null; clearRefs();
  readNum(t); schedule(0);
  const n = nextCell(t, e.shiftKey); if (n) n.focus(); else t.blur();
}, true);
// point-and-click: while a formula ends in an operator, "(" or "=", clicking a cell on the same line inserts its name
function clearRefs() { $$(".fx-ref").forEach(x => x.classList.remove("fx-ref")); }
document.addEventListener("mousedown", e => {
  const t = document.activeElement;
  if (!t || !t.classList || !t.classList.contains("num") || !isF(t.value) || e.target === t) return;
  const before = t.value.slice(0, t.selectionStart ?? t.value.length).replace(/\s+$/, "");
  if (!(/[=+\-*\/(]$/.test(before) || (t._ref && t._ref.end === t.selectionStart))) return;
  const td = e.target.closest && e.target.closest("#lgrid td");
  let ref = null, cell = null;
  if (e.target.matches && e.target.matches("[data-h=fx]")) { ref = "FX"; cell = e.target; }
  else if (td) {
    const inp = td.querySelector("input.num[data-k]"), m = /^tonnes(\d+)$/.exec(td.id || "");
    const i = inp ? +inp.dataset.i : m ? +m[1] : null, k = inp ? inp.dataset.k : m ? "tonnes" : null;
    if (i === null || !REF[k]) return;
    if (t.dataset.i === undefined || +t.dataset.i !== i) { e.preventDefault(); toast("On the Loose Cargo screen a formula can use cells of its own line (and FX)."); return; }
    ref = REF[k]; cell = td;
  } else return;
  e.preventDefault();
  let a = t.selectionStart ?? t.value.length, b = t.selectionEnd ?? a;
  if (t._ref && t._ref.end === a && a === b) a = t._ref.start;
  t.value = t.value.slice(0, a) + ref + t.value.slice(b);
  t.setSelectionRange(a + ref.length, a + ref.length); t._ref = {start: a, end: a + ref.length};
  clearRefs(); cell.classList.add("fx-ref");
  t.dispatchEvent(new Event("input", {bubbles: true}));
}, true);

$("#lAdd").onclick = () => { readDom(); job.lines.push(blankLine()); renderGrid(); schedule(0); };
$("#lDel").onclick = () => {
  readDom(); const s = $$(".lsel").filter(c => c.checked).map(c => +c.dataset.s);
  if (!s.length) return toast("Tick the lines first");
  job.lines = job.lines.filter((_, i) => !s.includes(i)); if (!job.lines.length) job.lines.push(blankLine());
  last = null; renderGrid(); schedule(0);
};
$("#lAddOther").onclick = () => { readDom(); job.others.push({name: "", amount: null, cur: "KES", vat: false}); renderOthers(); const n = $$("#lOthers input.nm").pop(); if (n) n.focus(); };
$("#lOthers").addEventListener("click", e => { const b = e.target.closest("[data-odel]"); if (!b) return; readDom(); job.others.splice(+b.dataset.odel, 1); renderOthers(); schedule(0); });

// "imported from picture – please check" banner + the picture next to the lines
function ocrCount() {
  const b = $("#lOcrBanner"); if (!b || b.classList.contains("hidden")) return;
  const n = job.lines.reduce((a, l) => a + (l.chk ? l.chk.length : 0), 0);
  $("#lOcrLeft").textContent = n ? `${n} highlighted cell(s) were hard to read – click each one and correct it (the highlight goes once you edit it).`
    : "No highlighted cells left – still compare the totals with the original.";
}
function showOcr(r, name) {
  const b = $("#lOcrBanner"); if (!b) return;
  if (!r) { b.classList.add("hidden"); $("#lOcrImg").removeAttribute("src"); return; }
  b.classList.remove("hidden");
  $("#lOcrTitle").textContent = `Imported from ${/\.pdf$/i.test(name || "") ? "a scanned PDF" : "a picture"} – please check`;
  if (r.preview) { $("#lOcrImg").src = r.preview; $("#lOcrPic").classList.remove("hidden"); } else $("#lOcrPic").classList.add("hidden");
  ocrCount();
}

// packing list upload
$("#lFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  if (window.PackingRegroup) window.PackingRegroup.rememberFile(f);
  const fd = new FormData(); fd.append("file", f);
  $("#lImpStatus").textContent = "Reading " + f.name + " …"; $("#lImpNotes").textContent = "";
  try {
    let r = null;
    try { r = await post("/api/loose/import", fd); }
    catch (err) {
      if (window.PackingRegroup && /\.(xlsx|xlsm)$/i.test(f.name)) {
        const previewed = await window.PackingRegroup.afterUpload(f, { lines: [] });
        if (previewed) return;
      }
      throw err;
    }
    if (window.PackingRegroup && /\.(xlsx|xlsm)$/i.test(f.name)) {
      const previewed = await window.PackingRegroup.afterUpload(f, r);
      if (previewed) {
        $("#lImpNotes").innerHTML = (r.notes || []).map(esc).join("<br>");
        return;
      }
    }
    readDom();
    const hasLines = job.lines.some(l => l.desc || l.gw || l.cbm || l.units);
    if (hasLines && !confirm(`Replace the ${job.lines.length} line(s) on screen with the ${r.lines.length} item(s) from ${f.name}?`)) { $("#lImpStatus").textContent = "Not replaced."; return; }
    const pic = r.source === "ocr";
    job.lines = r.lines.map(l => {
      const o = {desc: l.desc, type: l.type || "", units: l.units, gw: l.gw, cbm: l.cbm, l: l.l, w: l.w, h: l.h, override: null};
      if (pic && l.check && l.check.length) o.chk = l.check.slice();
      return o;
    });
    if (!job.lines.length) job.lines.push(blankLine());
    last = null; job._mfill = true; renderGrid(); schedule(0);
    const cols = Object.entries(r.columns || {}).map(([k, v]) => `${k.toUpperCase()} = “${v}”`).join(", ");
    showOcr(pic ? r : null, f.name);
    $("#lImpStatus").textContent = r.layout === "weight-list" ? `${f.name}: ${r.lines.length} group(s) read from a weight list without column titles (sheet “${r.sheet}”) – pieces and gross weight per group. Check the descriptions; type the CBM if known.` : pic ? `${f.name}: ${r.lines.length} item(s) read from the ${/\.pdf$/i.test(f.name) ? "scanned PDF" : "picture"}. Check every value against the original.`
      : r.source === "pdf-text" ? `${f.name}: ${r.lines.length} item(s) read from the PDF text. Check the type of each line.`
      : `${f.name}: ${r.lines.length} item(s) listed from sheet “${r.sheet}” (titles on row ${r.header_row}). Check the type of each line.`;
    $("#lImpNotes").innerHTML = [...(r.notes || []), cols ? "Columns read: " + cols : ""].filter(Boolean).map(esc).join("<br>");
  } catch (err) { $("#lImpStatus").textContent = err.message; }
  finally { e.target.value = ""; }
};

// save / open / new / export
$("#lSave").onclick = async () => {
  readDom();
  try { const r = await post("/api/loose/jobs", job); job.id = r.id; persist(); toast("Saved: " + r.title); } catch (e) { toast("Save failed: " + e.message); }
};
$("#lOpen").onclick = async () => {
  const r = await api("/api/loose/jobs");
  $("#lJobsList").innerHTML = r.jobs.length ? r.jobs.map(j => `<div class="jobrow" data-job="${esc(j.id)}" style="cursor:pointer;padding:4px;border-bottom:1px solid #eee"><b>${esc(j.title)}</b> · KES ${f2(j.grand_kes)} · ${esc(j.saved)} ${esc(j.saved_by || "")}</div>`).join("") : '<p class="hint">Nothing saved yet.</p>';
  $("#lJobsDlg").classList.remove("hidden");
};
$("#lJobsList").onclick = async e => {
  const d = e.target.closest("[data-job]"); if (!d) return;
  job = await api("/api/loose/jobs/" + d.dataset.job); job.others = job.others || []; job.lines = job.lines || [blankLine()];
  last = null; fErrs = {}; loadForm(); schedule(0); $("#lJobsDlg").classList.add("hidden");
};
$("#lNew").onclick = () => {
  if (!confirm("Start a new loose-cargo costing? Unsaved changes on screen will be cleared.")) return;
  job = freshJob(); last = null; fErrs = {};
  $("#lFile").value = ""; $("#lImpStatus").textContent = $("#lImpStatus").dataset.fresh; $("#lImpNotes").textContent = ""; showOcr(null);
  if (window.PackingRegroup) window.PackingRegroup.reset();
  localStorage.removeItem(KEY); loadForm(); schedule(0);
};
$("#lRefresh").onclick = () => { readDom(); schedule(0); toast("Recalculated"); };
$("#lExport").onclick = async () => {
  readDom();
  try {
    const r = await post("/api/loose/export", {job});
    toast("Excel saved: " + r.xlsx + (r.flags.length ? " – " + r.flags.length + " flag(s) to confirm" : ""), 4000);
    const a = document.createElement("a"); a.href = "/api/customs/engine/download/" + encodeURIComponent(r.xlsx); a.download = r.xlsx; document.body.appendChild(a); a.click(); a.remove();
  } catch (e) { toast("Export failed: " + e.message); }
};
$("#lQuote").onclick = async () => {
  readDom();
  const w = window.open("", "_blank");            // opened now so the pop-up is not blocked; filled when the PDF is ready
  try {
    const r = await post("/api/loose/quote", {job});
    const url = "/api/customs/engine/loose/view/" + encodeURIComponent(r.pdf);
    if (w) w.location = url; else location.href = url;
    toast("Quotation " + r.quote_no + " ready – use Print in the PDF viewer" + (r.flags.length ? " (" + r.flags.length + " item(s) marked TO CONFIRM)" : ""), 4500);
  } catch (e) { if (w) w.close(); toast("Quotation failed: " + e.message); }
};
document.addEventListener("click", e => { if (e.target.matches("[data-close]")) e.target.closest(".overlay").classList.add("hidden"); });

// rates dialog
const CH_KEYS = ["wharfage", "shore", "shipping", "agency_loose", "agency_mach", "facilitation", "fuel", "transport_mach", "transport_loose", "extra_km"];
function renderRates() {
  $("#rVat").value = +(rates.vat * 100).toFixed(4); $("#rFx").value = rates.fx;
  $("#rCharges").innerHTML = "<tr><th>Charge</th><th>Rate</th><th>Currency</th><th>Basis</th><th>+VAT</th></tr>" + CH_KEYS.map(k => {
    const c = rates.charges[k]; const hasRate = "rate" in c;
    return `<tr data-ch="${k}"><td>${esc(c.label)}</td><td>${hasRate ? `<input data-f="rate" value="${c.rate ?? ""}" placeholder="${c.rate == null ? "CONFIRM" : ""}">` : '<span class="hint">manual / tiers</span>'}</td>
      <td>${"cur" in c ? `<select data-f="cur"><option ${c.cur === "USD" ? "selected" : ""}>USD</option><option ${c.cur === "KES" ? "selected" : ""}>KES</option></select>` : "KES"}</td>
      <td>${k === "transport_loose" ? `<select data-f="basis"><option ${c.basis !== "Per truck" ? "selected" : ""}>Per tonne</option><option ${c.basis === "Per truck" ? "selected" : ""}>Per truck</option></select>` : esc(c.basis)}</td>
      <td><input type="checkbox" data-f="vat" ${c.vat ? "checked" : ""}></td></tr>`;
  }).join("");
  const TK = ["w", "h", "l_from", "l_to", "t_from", "t_to", "rate"];
  $("#rTiers").innerHTML = "<tr><th>Tier</th><th>Width &lt; (m)</th><th>Height &lt; (m)</th><th>Length from (m)</th><th>Length to (m)</th><th>Weight from (t)</th><th>Weight to (t)</th><th>Rate KES / unit</th><th>Note</th></tr>" +
    rates.tiers.map((t, i) => `<tr data-t="${i}"><td><input data-f="tier" value="${esc(t.tier)}" style="width:50px"></td>${TK.map(k => `<td><input data-f="${k}" value="${t[k] ?? ""}"></td>`).join("")}<td><input class="note" data-f="note" value="${esc(t.note)}"></td></tr>`).join("");
}
$("#lRatesBtn").onclick = async () => { rates = (await api("/api/loose/rates")).rates; renderRates(); $("#rMsg").textContent = ""; $("#lRatesDlg").classList.remove("hidden"); };
$("#rSave").onclick = async () => {
  const r = {vat: parseNum($("#rVat").value) / 100, fx: parseNum($("#rFx").value), charges: {}, tiers: []};
  $$("#rCharges tr[data-ch]").forEach(tr => { const c = {}; tr.querySelectorAll("[data-f]").forEach(x => c[x.dataset.f] = x.type === "checkbox" ? x.checked : x.value); r.charges[tr.dataset.ch] = c; });
  $$("#rTiers tr[data-t]").forEach(tr => { const t = {}; tr.querySelectorAll("[data-f]").forEach(x => t[x.dataset.f] = x.value); r.tiers.push(t); });
  try { rates = (await post("/api/loose/rates", {rates: r})).rates; renderRates(); $("#rMsg").textContent = "Saved on the host PC."; schedule(0); } catch (e) { $("#rMsg").textContent = e.message; }
};
$("#rReset").onclick = async () => { if (!confirm("Go back to the standard rates (8.3 / 9 / 150 / 350 / 30,000, tiers T1–T4)?")) return; rates = (await post("/api/loose/rates", {reset: true})).rates; renderRates(); schedule(0); };

// ---------------- 4. duty by weight (v1.3.3 used machinery; v1.3.4 cargo types) – FOB = kg × unit price, FREIGHT mandatory, CFR, HS + duty %, taxes
const hsFmt = h => { h = String(h || "").replace(/\D/g, ""); return h.length === 8 ? h.slice(0, 4) + "." + h.slice(4, 6) + "." + h.slice(6) : h; };
const pct = v => (v === null || v === undefined || isNaN(v)) ? "" : String(+(v * 100).toFixed(4));
const nz = v => v === null || v === undefined;
let ctypes = null;
const ctype = k => (ctypes || []).find(t => t.key === k) || (ctypes || [])[0] || {};
function machInit() { job.mach = job.mach || {}; job.mach.rows = job.mach.rows || []; if (!job.mach.cargo_type) job.mach.cargo_type = "used_machinery"; return job.mach; }
const mBlank = (src = null) => ({src, desc: "", cargo_type: "", gw: null, usd_kg: null, hs: "", duty_pct: null});
const unitMul = () => ($("#mUnit").value === "ton" ? 1000 : 1);
const priceShow = kg => nz(kg) ? "" : String(+(kg * unitMul()).toFixed(6));
function frMode() { const m = machInit(); return m.freight_mode || ctype(m.cargo_type).freight_mode || "lump"; }
function renderMachTop() {
  const m = machInit(), t = ctype(m.cargo_type);
  $("#mType").innerHTML = (ctypes || []).map(x => `<option value="${x.key}" ${x.key === m.cargo_type ? "selected" : ""}>${esc(x.label)}</option>`).join("");
  $("#mUnit").value = m.price_unit === "ton" ? "ton" : "kg";
  $("#mFrMode").value = frMode();
  const p = $("#mPrice"), f = $("#mFreight");
  [p, f].forEach(el => { delete el.dataset.auto; el.classList.remove("auto"); });
  if (nz(m.usd_kg)) { p.value = priceShow(t.usd_kg); if (p.value) { p.dataset.auto = "1"; p.classList.add("auto"); } } else p.value = priceShow(m.usd_kg);
  p.placeholder = nz(t.usd_kg) ? "TO CONFIRM" : "";
  if (frMode() === "per_ton") {
    if (nz(m.freight_ton)) { f.value = nz(t.freight_ton) ? "" : String(t.freight_ton); if (f.value) { f.dataset.auto = "1"; f.classList.add("auto"); } } else f.value = String(m.freight_ton);
  } else f.value = nz(m.freight) ? "" : String(m.freight);
  f.placeholder = "required";
  $("#mTypeNote").textContent = t.note || "";
}
function renderMach() {
  const m = machInit();
  renderMachTop();
  const u = $("#mUnit").value === "ton" ? "ton" : "kg";
  const opts = r => `<option value="" ${!r.cargo_type ? "selected" : ""}>(as above)</option>` + (ctypes || []).map(x => `<option value="${x.key}" ${x.key === r.cargo_type ? "selected" : ""}>${esc(x.label)}</option>`).join("");
  $("#mItems").innerHTML = m.rows.length ? `<tr><th>#</th><th>Item</th><th>Cargo type</th><th>Gross weight (kg)</th><th>Unit price<br><small>USD / ${u}</small></th><th>FOB USD<br><small>weight × price</small></th><th>Freight USD</th><th>HS code</th><th>Duty %</th><th>Check</th><th></th></tr>` +
    m.rows.map((r, i) => `<tr data-mrow="${i}"><td>${i + 1}</td>
      <td><input class="d" data-mi="${i}" data-mk="desc" value="${esc(r.desc)}" placeholder="e.g. Used Excavator / HR coils"></td>
      <td><select data-mi="${i}" data-mk="cargo_type">${opts(r)}</select></td>
      <td><input class="n mnum" data-mi="${i}" data-mk="gw" value="${esc(showVal(r.gw))}" inputmode="decimal"></td>
      <td><input class="n mnum" data-mi="${i}" data-mk="usd_kg" value="${esc(priceShow(r.usd_kg))}" inputmode="decimal"></td>
      <td class="r" id="mfob${i}"></td><td class="r" id="mfr${i}"></td>
      <td><input class="hs" data-mi="${i}" data-mk="hs" value="${esc(hsFmt(r.hs))}" placeholder="auto"> <button class="mok hidden" data-mok="${i}" title="Use the suggested HS code">✔ use</button></td>
      <td><input class="n mnum" data-mi="${i}" data-mk="duty_pct" value="${esc(showVal(r.duty_pct))}" inputmode="decimal" style="width:70px"></td>
      <td class="fl" id="mfl${i}"></td><td><button data-mdel="${i}" title="Remove">✕</button></td></tr>`).join("") : "";
  if (last && last.mach) paintMach(last.mach);
}
function readMach() {
  const m = machInit(), mul = unitMul();
  m.cargo_type = $("#mType").value || m.cargo_type; m.price_unit = $("#mUnit").value;   // freight_mode is set by its own selector
  const p = $("#mPrice"), pv = parseNum(p.value);
  m.usd_kg = (p.dataset.auto || pv === null || isNaN(pv)) ? null : pv / mul;      // blank / preset shown = use the cargo type preset
  const f = $("#mFreight"), fv = f.value.trim(), fn = parseNum(fv), val = (fv === "" || fn === null || isNaN(fn)) ? null : fn;
  if (frMode() === "per_ton") m.freight_ton = f.dataset.auto ? null : val; else m.freight = val;
  $$("#mItems [data-mi]").forEach(el => {
    const r = m.rows[+el.dataset.mi]; if (!r) return; const k = el.dataset.mk;
    if (k === "cargo_type") { r.cargo_type = el.value; return; }
    if (el.dataset.auto) { r[k] = k === "desc" ? r[k] : (k === "hs" ? "" : null); return; }   // shown from the packing list / preset / suggestion
    if (k === "desc") r.desc = el.value;
    else if (k === "hs") { r.hs = el.value.replace(/\D/g, ""); r.hs_auto = false; }
    else { const n = parseNum(el.value); r[k] = (n === null || isNaN(n)) ? null : (k === "usd_kg" ? n / mul : n); }
  });
}
function setAuto(el, v) {
  if (!el || el === document.activeElement) return;
  if (el.value === "" || el.dataset.auto) { if (v === "" || v === null || v === undefined) { el.value = ""; delete el.dataset.auto; el.classList.remove("auto"); } else { el.value = v; el.dataset.auto = "1"; el.classList.add("auto"); } }
}
const perKgTon = kg => nz(kg) ? "TO CONFIRM" : `USD ${+kg.toFixed(6)}/kg (= ${f2(kg * 1000)}/ton)`;
function paintMach(M) {
  if (!M) return;
  if (M.types) ctypes = M.types;
  const m = machInit(), USD = v => "USD " + f2(v), KES = v => "KES " + f2(v);
  M.rows.forEach((x, i) => {
    const r = m.rows[i]; if (!r) return;
    const q = k => $(`#mItems [data-mi="${i}"][data-mk="${k}"]`);
    if (!r.desc && x.desc) setAuto(q("desc"), x.desc);
    if (nz(r.gw)) setAuto(q("gw"), x.gw ? showVal(x.gw) : "");
    if (nz(r.usd_kg)) setAuto(q("usd_kg"), priceShow(x.usd_kg));
    if (!r.hs) setAuto(q("hs"), hsFmt(x.hs));
    if (nz(r.duty_pct)) setAuto(q("duty_pct"), x.hs && x.hs.length === 8 ? pct(x.duty_rate) : "");
    const b = $(`[data-mok="${i}"]`); if (b) b.classList.toggle("hidden", !(x.hs_suggested));
    const fo = $("#mfob" + i); if (fo) fo.textContent = nz(x.usd_kg) ? "TO CONFIRM" : f2(x.fob);
    const fr = $("#mfr" + i); if (fr) fr.textContent = nz(x.freight) ? "" : f2(x.freight);
    const fl = $("#mfl" + i); if (fl) fl.textContent = x.flag;
  });
  const tg = M.rows.reduce((a, x) => a + (x.gw || 0), 0) / 1000;
  $("#mPriceAlt").textContent = nz(M.usd_kg) ? "no preset – type the unit price (TO CONFIRM)" : "= " + perKgTon(M.usd_kg) + (M.usd_kg_src === "preset" ? " · preset, editable" : " · typed");
  $("#mFrAlt").textContent = M.freight_mode === "per_ton" ? (nz(M.freight_ton) ? "USD per ton × weight in tonnes" : `USD ${M.freight_ton}/ton × ${f3(tg)} t = USD ${f2(M.freight_ton * tg)}`) : "one amount for the shipment, shared by weight";
  $("#mFreight").closest("label").classList.toggle("need", !!M.rows.length && !!M.blocked && /FREIGHT/.test(M.blocked));
  $("#mPrice").closest("label").classList.toggle("need", !!M.rows.length && !!M.blocked && /UNIT PRICE/.test(M.blocked));
  if (!M.rows.length) { $("#mOut").innerHTML = '<p class="hint">Pick the cargo type, then add the items with “+ Item” or “Fill from packing list”. FOB is always weight × unit price.</p>'; return; }
  const fob = M.rows.reduce((a, x) => a + x.fob, 0), one = M.rows.length === 1 ? M.rows[0] : null;
  const fobSub = one ? `${f0(one.gw)} kg × ${perKgTon(one.usd_kg)}` : `${M.rows.length} items, each weight × unit price`;
  let h = `<table><tr><td class="lbl">COST OF GOODS (FOB)</td><td><span class="sub">${esc(fobSub)}</span> &nbsp; ${M.blocked && /UNIT PRICE/.test(M.blocked) ? "—" : USD(fob)}</td></tr>`;
  if (M.blocked) {
    h += `<tr><td class="lbl">FREIGHT</td><td>—</td></tr></table><div class="mblock" id="mBlocked">⚠ ${esc(M.blocked)}</div>`;
    $("#mOut").innerHTML = h; return;
  }
  const T = M.totals, fx = M.fx;
  const frSub = M.freight_mode === "per_ton" ? (M.rows.every(x => x.freight_ton === M.rows[0].freight_ton) ? `${f3(T.gw / 1000)} t × USD ${M.rows[0].freight_ton}/ton` : "weight (t) × freight per ton of each item") : "lump sum, shared by weight";
  h += `<tr><td class="lbl">FREIGHT</td><td><span class="sub">${esc(frSub)}</span> &nbsp; ${USD(T.freight)}</td></tr>
    <tr class="cfr"><td class="lbl">CFR</td><td><span class="sub">FOB + freight · KES ${f2(T.cif_kes)} at ${fx}</span> &nbsp; ${USD(T.cif_usd)}</td></tr>
    <tr class="small"><td colspan="2">Customs value = CFR (no insurance is added – same rule as the duty calculator / template).</td></tr><tr class="sep"><td></td></tr>`;
  const dtxt = x => `Duty ${pct(x.duty_rate)}%` + (x.spec ? ` or USD ${x.spec}/t (higher)` : "");
  M.rows.forEach((x, i) => {
    h += `<tr class="hs"><td class="lbl">HS ${esc(hsFmt(x.hs) || "TO CONFIRM")}${M.rows.length > 1 ? ` <span class="sub">item ${i + 1}</span>` : ""}<div class="sub">${esc(x.desc)}${x.hs_desc ? " – " + esc(x.hs_desc) : ""}</div></td>
      <td>${dtxt(x)} <div class="sub">${esc(x.hs_suggested ? "suggested – confirm" : x.duty_src ? "tariff: " + x.duty_src : "TO CONFIRM")}</div></td></tr>`;
  });
  const idr = one ? (one.duty_spec ? ` (USD ${one.spec}/t × ${f3(one.gw / 1000)} t – higher than ${pct(one.duty_rate)}%)` : ` (${pct(one.duty_rate)}%)`) : "";
  h += `<tr class="sep"><td></td></tr><tr><td>Import duty${idr}</td><td>${KES(T.duty)}</td></tr>` +
    (T.excise ? `<tr><td>Excise duty</td><td>${KES(T.excise)}</td></tr>` : "") +
    `<tr><td>VAT ${pct(M.vat)}%</td><td>${KES(T.vat)}</td></tr><tr><td>IDF + RDL ${pct(M.idf)}%</td><td>${KES(T.idf)}</td></tr>
    <tr><td>MSS levy (USD ${M.mss}/tonne)</td><td>${KES(T.mss)}</td></tr>
    <tr class="grand"><td class="lbl">TOTAL DUTY &amp; TAXES</td><td><span class="sub">USD ${f2(T.total_usd)}</span> &nbsp; ${KES(T.total)}</td></tr></table>`;
  if (M.flags.length) h += `<div class="mflags">${M.flags.map(f => "• " + esc(f)).join("<br>")}</div>`;
  $("#mOut").innerHTML = h;
}
function machFill(quiet) {
  readDom(); const m = machInit(), L = (last && last.lines) || [];
  let idx = job.lines.map((l, i) => i).filter(i => (L[i] && L[i].type === "Machinery"));
  if (!idx.length || m.cargo_type !== "used_machinery") idx = job.lines.map((l, i) => i).filter(i => job.lines[i].gw);
  if (!idx.length) { if (!quiet) toast("No packing-list lines with a weight yet."); return; }
  if (!quiet && m.rows.length && !confirm(`Replace the ${m.rows.length} item(s) with ${idx.length} from the packing list?`)) return;
  m.rows = idx.map(i => mBlank(i)); renderMach(); schedule(0);
}
$("#mFill").onclick = () => machFill(false);
$("#mAdd").onclick = () => { readDom(); machInit().rows.push(mBlank()); renderMach(); const d = $$("#mItems input.d").pop(); if (d) d.focus(); schedule(0); };
$("#mType").onchange = () => {          // a new cargo type: its preset unit price / freight are filled in (still editable)
  readDom(); const m = machInit(); m.cargo_type = $("#mType").value; m.usd_kg = null; m.freight_ton = null; m.freight_mode = ctype(m.cargo_type).freight_mode;
  renderMach(); schedule(0);
};
$("#mUnit").onchange = () => { const m = machInit(); m.price_unit = $("#mUnit").value; renderMach(); schedule(0); };
$("#mFrMode").onchange = () => { const m = machInit(), v = $("#mFrMode").value; readDom(); m.freight_mode = v; renderMach(); schedule(0); };
$("#mItems").addEventListener("click", e => {
  const d = e.target.closest("[data-mdel]"), ok = e.target.closest("[data-mok]");
  if (d) { readDom(); machInit().rows.splice(+d.dataset.mdel, 1); renderMach(); schedule(0); }
  if (ok) { readDom(); const i = +ok.dataset.mok, x = last && last.mach && last.mach.rows[i]; if (x) { job.mach.rows[i].hs = x.hs; job.mach.rows[i].hs_auto = false; } renderMach(); schedule(0); }
});
$("#mItems").addEventListener("change", e => { if (e.target.dataset.mk === "cargo_type") { readDom(); const r = job.mach.rows[+e.target.dataset.mi]; r.usd_kg = null; r.hs = ""; r.duty_pct = null; renderMach(); schedule(0); } });
document.addEventListener("input", e => {
  const t = e.target; if (!t.closest || !t.closest("#machBox")) return;
  if (t.dataset.auto) { delete t.dataset.auto; t.classList.remove("auto"); }
}, true);
// v1.3.5 printable DUTY ESTIMATE (separate from the quotation): PDF on the letterhead, opened in a new tab for printing
$("#mEstimate").onclick = async () => {
  readDom();
  const w = window.open("", "_blank");
  try {
    const r = await post("/api/loose/estimate", {job});
    const url = "/api/customs/engine/loose/view/" + encodeURIComponent(r.pdf);
    if (w) w.location = url; else location.href = url;
    toast("Duty estimate " + r.ref + " ready – use Print in the PDF viewer" + (r.flags.length ? " (" + r.flags.length + " item(s) to confirm)" : ""), 4500);
  } catch (e) { if (w) w.close(); toast("Duty estimate not made: " + e.message, 5000); }
};
// cargo type rates panel (data\cargo_type_rates.json on the host PC)
function renderTypes(list) {
  $("#ctTable").innerHTML = "<tr><th>Cargo type</th><th>Unit price USD / kg</th><th>= USD / ton</th><th>Freight USD / ton</th><th>Freight</th><th>HS suggestion</th><th>Note</th></tr>" +
    list.map(t => `<tr data-ct="${t.key}"><td><input data-f="label" value="${esc(t.label)}" style="width:170px"></td>
      <td><input data-f="usd_kg" value="${nz(t.usd_kg) ? "" : t.usd_kg}" placeholder="TO CONFIRM" style="width:90px"></td><td class="r" data-ton>${nz(t.usd_kg) ? "—" : f2(t.usd_kg * 1000)}</td>
      <td><input data-f="freight_ton" value="${nz(t.freight_ton) ? "" : t.freight_ton}" placeholder="typed per job" style="width:90px"></td>
      <td><select data-f="freight_mode"><option value="per_ton" ${t.freight_mode === "per_ton" ? "selected" : ""}>per ton × weight</option><option value="lump" ${t.freight_mode === "lump" ? "selected" : ""}>lump sum</option></select></td>
      <td><input data-f="hs" value="${esc(hsFmt(t.hs))}" style="width:100px"></td><td><input data-f="note" value="${esc(t.note)}" style="width:240px"></td></tr>`).join("");
}
$("#mTypesBtn").onclick = async () => { const r = await api("/api/cargo_types"); renderTypes(r.types); $("#ctMsg").textContent = ""; $("#mTypesDlg").classList.remove("hidden"); };
$("#ctTable").addEventListener("input", e => { if (e.target.dataset.f === "usd_kg") { const n = parseNum(e.target.value), td = e.target.closest("tr").querySelector("[data-ton]"); td.textContent = n === null || isNaN(n) ? "—" : f2(n * 1000); } });
$("#ctSave").onclick = async () => {
  const types = $$("#ctTable tr[data-ct]").map(tr => { const o = {key: tr.dataset.ct}; tr.querySelectorAll("[data-f]").forEach(x => o[x.dataset.f] = x.value); return o; });
  try { ctypes = (await post("/api/cargo_types", {types})).types; renderTypes(ctypes); $("#ctMsg").textContent = "Saved on the host PC (data\\cargo_type_rates.json)."; renderMach(); schedule(0); } catch (e) { $("#ctMsg").textContent = e.message; }
};
$("#ctReset").onclick = async () => { if (!confirm("Go back to the standard cargo type rates (0.829 / 0.502 / 0.760 per kg, freight 50 per ton)?")) return; ctypes = (await post("/api/cargo_types", {reset: true})).types; renderTypes(ctypes); renderMach(); schedule(0); };

async function boot() {
  $("#lImpStatus").dataset.fresh = $("#lImpStatus").dataset.fresh || $("#lImpStatus").textContent;
  const st = await api("/api/status");
  if (!st.authed) { showLogin(st.needs_setup && st.is_host); return; }
  $("#who").textContent = st.user ? "👤 " + st.user : "";
  rates = (await api("/api/loose/rates")).rates;
  ctypes = (await api("/api/cargo_types")).types;
  const saved = localStorage.getItem(KEY);
  try { job = saved ? JSON.parse(saved) : freshJob(); } catch (e) { job = freshJob(); }
  job.others = job.others || []; job.lines = job.lines && job.lines.length ? job.lines : [blankLine()]; job.header = job.header || {};
  loadForm(); schedule(0);
}
boot();
