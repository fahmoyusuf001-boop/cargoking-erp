"use strict";
(function () {
  const $ = (s) => document.querySelector(s);
  const f2 = (v) => (v === undefined || v === null || isNaN(v)) ? "" : Number(v).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (v) => `${+(Number(v || 0) * 100).toFixed(2)}%`;
  let plan = null;
  let included = [];
  let decisions = [];

  function freightValue() {
    const raw = ($("[data-p=freight]") || {}).value;
    if (raw == null || String(raw).trim() === "") return null;
    const n = Number(String(raw).replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  function fxValue() {
    const n = Number(String(($("[data-p=fx]") || {}).value || "130").replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : 130;
  }
  function vatValue() {
    const n = Number(String(($("[data-p=vat]") || {}).value || "16").replace(/,/g, ""));
    return Number.isFinite(n) ? n / 100 : 0.16;
  }
  function idfValue() {
    const n = Number(String(($("[data-p=idf]") || {}).value || "4.5").replace(/,/g, ""));
    return Number.isFinite(n) ? n / 100 : 0.045;
  }
  function payloadLines() {
    return (plan && plan.lines || []).map((line) => ({
      desc: line.desc, hs: line.hs, qty: line.qty, gw: line.gw, cbm: line.cbm, fob: line.fob,
      duty: line.dutyRate, spec: line.spec, excRate: line.excRate,
    }));
  }
  async function postJson(url, body) {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || response.statusText);
    return data;
  }
  function money(n) { return "KES " + f2(n); }
  function card(title, totals, extra) {
    return `<div class="pl-card${title.indexOf("Saved") >= 0 ? " saved" : ""}"><h4>${title}</h4>
      <p><b>${totals.items}</b> items</p>
      <p>CBM ${f2(totals.cbm)}</p>
      <p>Weight ${f2(totals.gw)} kg</p>
      <p>FOB USD ${f2(totals.fob)}</p>
      <p>Import duty ${money(totals.importDuty)}</p>
      <p>Excise ${money(totals.excise)}</p>
      <p>VAT ${money(totals.vat)}</p>
      <p>IDF ${money(totals.idf)} · RDL ${money(totals.rdl)}</p>
      <p><b>Total tax ${money(totals.total)}</b></p>
      ${extra || ""}</div>`;
  }
  function paint() {
    if (!plan) return;
    $("#plPlanOut").classList.remove("hidden");
    const savedCard = `<div class="pl-card saved"><h4>Estimated Tax Saved</h4>
      <p><b>${money(plan.savedKes)}</b> (${f2(plan.savedPct)}%)</p>
      <p>${plan.kept} kept · ${plan.leftOut} left out</p>
      <p>CBM left out ${f2(plan.full.cbm - plan.selected.cbm)}</p>
      <p>Weight left out ${f2(plan.full.gw - plan.selected.gw)} kg</p>
      <p>FOB left out USD ${f2(plan.full.fob - plan.selected.fob)}</p></div>`;
    $("#plPlanCompare").innerHTML = card("Full Packing List", plan.full) + card("Selected to Load", plan.selected) + savedCard;
    const rows = plan.lines.map((line, index) => {
      const keep = included[index] !== false;
      const decision = decisions[index];
      const badge = decision ? `<span class="tag ${decision.keep ? "keep" : "leave"}">${decision.keep ? "Keep" : "Leave Out"}</span>` : "";
      return `<tr class="${keep ? "" : "leave"}">
        <td><label><input type="checkbox" data-pl-include="${index}" ${keep ? "checked" : ""}> Load</label></td>
        <td>${index + 1}</td>
        <td>${escapeHtml(line.desc)}</td>
        <td>${escapeHtml(line.hs)}</td>
        <td class="n">${f2(line.gw)}</td>
        <td class="n">${f2(line.cbm)}</td>
        <td class="n">${f2(line.fob)}</td>
        <td class="n">${pct(line.dutyRate)}</td>
        <td class="n">${f2(line.importDuty)}</td>
        <td class="n">${f2(line.excise)}</td>
        <td class="n">${f2(line.vat)}</td>
        <td class="n">${f2(line.idf)}</td>
        <td class="n">${f2(line.rdl)}</td>
        <td class="n"><b>${f2(line.total)}</b></td>
        <td class="n">${line.taxPerCbm == null ? "—" : f2(line.taxPerCbm)}</td>
        <td class="n">${line.taxPerKg == null ? "—" : f2(line.taxPerKg)}</td>
        <td>${badge}</td>
        <td class="reason">${escapeHtml(decision ? decision.reason : "")}</td>
      </tr>`;
    }).join("");
    $("#plPlanTable").innerHTML = `<tr><th>Include / Load</th><th>#</th><th>Description</th><th>HS</th><th>GW kg</th><th>CBM</th><th>FOB</th><th>Duty %</th><th>Import duty</th><th>Excise</th><th>VAT</th><th>IDF</th><th>RDL</th><th>Total tax</th><th>Tax / CBM</th><th>Tax / kg</th><th>Plan</th><th>Reason</th></tr>${rows}`;
  }
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  }
  async function recalc() {
    if (!plan) return;
    const freight = freightValue();
    if (freight == null) { $("#plPlanStatus").textContent = "Enter the freight (B7) before calculating packing-list taxes."; return; }
    plan = await postJson("/api/customs/packing-plan", { fx: fxValue(), freight, vat: vatValue(), idf: idfValue(), lines: payloadLines(), included });
    included = plan.included.slice();
    paint();
  }
  window.resetPackingPlan = function () {
    plan = null; included = []; decisions = [];
    const file = $("#plPlanFile"); if (file) file.value = "";
    const instr = $("#plPlanInstr"); if (instr) instr.value = "";
    const out = $("#plPlanOut"); if (out) out.classList.add("hidden");
    const status = $("#plPlanStatus"); if (status) status.textContent = "Upload .xlsx, .xls or a text PDF packing list. This does not load the workings grid and does not save.";
    const notice = $("#plPlanNotice"); if (notice) notice.textContent = "";
    const summary = $("#plPlanSummary"); if (summary) summary.textContent = "";
  };

  const btn = $("#plPlanBtn");
  if (btn) btn.onclick = () => $("#plPlanSection").scrollIntoView({ behavior: "smooth" });
  const file = $("#plPlanFile");
  if (file) file.onchange = async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    const freight = freightValue();
    if (freight == null) { $("#plPlanStatus").textContent = "Enter the freight (B7) before uploading a packing list for tax planning."; file.value = ""; return; }
    $("#plPlanStatus").textContent = "Reading " + chosen.name + "…";
    const fd = new FormData();
    fd.append("file", chosen);
    fd.append("fx", String(fxValue()));
    fd.append("freight", String(freight));
    fd.append("vat", String(vatValue()));
    fd.append("idf", String(idfValue()));
    try {
      const response = await fetch("/api/customs/packing-plan", { method: "POST", body: fd, headers: { accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not read this packing list");
      plan = data;
      included = (data.included || data.lines.map(() => true)).slice();
      decisions = [];
      $("#plPlanNotice").textContent = "";
      $("#plPlanSummary").textContent = "";
      $("#plPlanStatus").textContent = `${data.file || chosen.name}: ${data.lines.length} lines. Tick or untick Include / Load. Nothing is saved.`;
      paint();
    } catch (error) {
      $("#plPlanStatus").textContent = error.message;
    }
    file.value = "";
  };
  const table = $("#plPlanTable");
  if (table) table.addEventListener("change", async (event) => {
    const box = event.target;
    if (!box || box.dataset.plInclude == null) return;
    included[+box.dataset.plInclude] = box.checked;
    try { await recalc(); } catch (error) { $("#plPlanStatus").textContent = error.message; }
  });
  const apply = $("#plPlanApply");
  if (apply) apply.onclick = async () => {
    if (!plan) { $("#plPlanNotice").textContent = "Upload a packing list first."; return; }
    const freight = freightValue();
    if (freight == null) { $("#plPlanNotice").textContent = "Enter the freight (B7) first."; return; }
    $("#plPlanNotice").textContent = "Applying instructions…";
    try {
      const data = await postJson("/api/customs/ai-plan", {
        instructions: ($("#plPlanInstr").value || "").trim(),
        fx: fxValue(), freight, vat: vatValue(), idf: idfValue(),
        lines: payloadLines(),
      });
      plan = data;
      included = data.included.slice();
      decisions = data.decisions || [];
      $("#plPlanNotice").textContent = data.notice || (data.source === "ai" ? "Instructions applied. Taxes recalculated by the ERP duty engine." : "");
      $("#plPlanSummary").textContent = data.summary || "";
      paint();
    } catch (error) {
      $("#plPlanNotice").textContent = error.message;
    }
  };
  const reset = $("#plPlanReset");
  if (reset) reset.onclick = async () => {
    if (!plan) return;
    included = plan.lines.map(() => true);
    decisions = [];
    $("#plPlanSummary").textContent = "";
    $("#plPlanNotice").textContent = "All lines selected again.";
    try { await recalc(); } catch (error) { $("#plPlanStatus").textContent = error.message; }
  };
})();
