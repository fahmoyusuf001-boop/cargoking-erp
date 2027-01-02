"use strict";
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const f2 = (v) => Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const f0 = (v) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const f1 = (v) => Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const loose = document.body.classList.contains("loosepage");
  let lastFile = null;
  let result = null;
  let originalLines = [];
  let originalSnapshot = null;
  let previousValues = [];
  let pendingRemoval = "";
  let pendingPlan = null;
  let undoStack = [];
  let history = [];
  let chatOpen = false;
  let regroupBusy = false;
  let rateConfirmed = false;
  let sourcePerUsd = 0;
  const calcKesUsd = () => {
    const fxUsd = document.querySelector("[data-p=fx_usd]");
    const fx = document.querySelector("[data-p=fx]");
    const n = (el) => {
      const v = parseFloat(String((el && el.value) || "").replace(/,/g, ""));
      return Number.isFinite(v) ? v : 0;
    };
    return n(fxUsd) || n(fx) || 130;
  };
  const invoiceCurrency = () => (result && result.currency && result.currency.code) || "USD";
  const needsRate = () => invoiceCurrency() !== "USD";
  function quote() {
    const amount = Number(result && result.totals && result.totals.fob) || 0;
    const kesUsd = calcKesUsd();
    const perUsd = sourcePerUsd;
    if (!needsRate()) return { fobUsd: amount, fobKes: amount * kesUsd, kesPerSource: kesUsd, sourcePerUsd: 1 };
    const fobUsd = perUsd > 0 ? amount / perUsd : 0;
    const kesPerSource = perUsd > 0 ? kesUsd / perUsd : 0;
    return { fobUsd, fobKes: amount * kesPerSource, kesPerSource, sourcePerUsd: perUsd };
  }
  function paintCurrency() {
    const box = $("#regroupCurrency");
    if (!box || !result) return;
    const cur = result.currency || { code: "USD", label: "USD", originalAmount: result.totals.fob || 0 };
    const kesUsd = calcKesUsd();
    const q = quote();
    const iso = cur.code === "CNY" ? "CNY" : cur.code;
    const originalLabel = cur.code === "CNY" ? "RMB" : iso;
    if (cur.code === "USD") {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }
    box.classList.remove("hidden");
    box.classList.toggle("ok", rateConfirmed);
    const kesHint = cur.kesHint && cur.kesHint.rate
      ? `<p>The sheet states a KES rate of ${esc(cur.kesHint.rate)}. ${Math.abs(cur.kesHint.rate - (q.kesPerSource || kesUsd)) / (q.kesPerSource || kesUsd || 1) > 0.02 ? "<b>This differs by more than 2% from the calculator rate.</b>" : "This matches the calculator rate within 2%."}</p>`
      : "";
    const converted = rateConfirmed && q.sourcePerUsd
      ? `<p><b>Invoice is in ${esc(cur.label)} – ${originalLabel} ${f2(cur.originalAmount || result.totals.fob)}.</b> Converted at 1 USD = ${esc(q.sourcePerUsd)} ${esc(iso)} → FOB USD ${f2(q.fobUsd)}. KES rate used: ${esc(kesUsd)}. KES equivalent: ${f2(q.fobKes)}. B6 will be KES per ${esc(iso)} (${q.kesPerSource.toFixed(4)}).</p>`
      : `<p><b>Invoice is in ${esc(cur.label)} – ${originalLabel} ${f2(cur.originalAmount || result.totals.fob)}.</b> These amounts are not USD. Enter the conversion rate you used and confirm it before ACD. KES/USD on the calculator: ${esc(kesUsd)}.</p>`;
    box.innerHTML = `<h4>${rateConfirmed ? "Currency confirmed" : "Currency alert"}</h4>${converted}${kesHint}
      <p>CIF (KES) = FOB (${esc(iso)}) × B6 (KES per ${esc(iso)}) + freight share (USD) × KES/USD. B7 freight stays USD.</p>
      <div class="rg-rate">
        <label>1 USD = X ${esc(iso)}<input id="regroupSourceRate" type="text" inputmode="decimal" value="${sourcePerUsd || ""}" placeholder="e.g. 7.20"></label>
        <label>KES per USD (freight)<input id="regroupKesUsd" type="text" inputmode="decimal" value="${kesUsd || ""}"></label>
        <button type="button" id="regroupConfirmRate" class="primary">${rateConfirmed ? "Rate confirmed" : "Confirm conversion rate"}</button>
      </div>
      ${rateConfirmed ? "" : "<p><b>Proceed with this list for ACD is blocked until the conversion rate is confirmed.</b></p>"}`;
  }
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const uniqueNote = (note) => [...new Set(String(note || "").split(/\s*·\s*/).map((part) => part.trim()).filter(Boolean))].join(" · ");

  function panel() { return $("#regroupPanel"); }
  function statusEl() { return loose ? $("#lImpStatus") : $("#impStatus"); }

  const CLIENT_TIMEOUT_MS = 65000;
  function hideImportCheck() {
    const check = $("#importCheck");
    if (check) { check.classList.add("hidden"); check.innerHTML = ""; }
  }
  async function fetchWithTimeout(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    } catch (error) {
      if (error && (error.name === "AbortError" || error.name === "TimeoutError")) {
        throw new Error("This packing-list request timed out. The list was not left spinning. Try again in a moment.");
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  async function postForm(url, file) {
    const fd = new FormData();
    fd.append("file", file);
    const response = await fetchWithTimeout(url, { method: "POST", body: fd, headers: { accept: "application/json" } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not regroup this packing list");
    return data;
  }
  async function postJson(url, body) {
    const response = await fetchWithTimeout(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not discuss this packing list");
    return data;
  }

  function paint() {
    const box = panel();
    if (!box || !result) return;
    box.classList.remove("hidden");
    const hiCbm = result.highlights && result.highlights.biggestCbm;
    const hiKg = result.highlights && result.highlights.biggestWeight;
    $("#regroupCallout").innerHTML = `
      <div class="rg-chip cbm"><b>Biggest CBM</b> ${esc(hiCbm ? hiCbm.desc : "—")} · ${hiCbm ? f2(hiCbm.cbm) : "—"} CBM</div>
      <div class="rg-chip kg"><b>Biggest Weight</b> ${esc(hiKg ? hiKg.desc : "—")} · ${hiKg ? f1(hiKg.kg) : "—"} kg</div>
      <div class="rg-chip tot"><b>Totals</b> ${f0(result.totals.ctns)} CTNS · ${f2(result.totals.cbm)} CBM · ${f1(result.totals.kg)} kg${result.nwKg ? " · NW " + f1(result.nwKg) : ""}${result.totals.fob ? " · FOB " + ((result.currency && result.currency.code && result.currency.code !== "USD") ? ((result.currency.code === "CNY" ? "RMB " : result.currency.code + " ") + f2(result.totals.fob) + (rateConfirmed && quote().fobUsd ? " → USD " + f2(quote().fobUsd) : " (not USD)")) : "USD " + f2(result.totals.fob)) : " · FOB blank"}</div>
      <div class="rg-chip cap"><b>ACD list</b> ${esc(result.consolidationNote || ((result.lines || []).length + " ACD lines (max 20)"))}</div>`;
    const rows = (result.lines || []).map((line, index) => {
      const badges = [];
      if (hiCbm && hiCbm.index === index) badges.push('<span class="rg-badge cbm">Biggest CBM</span>');
      if (hiKg && hiKg.index === index) badges.push('<span class="rg-badge kg">Biggest Weight</span>');
      if (line.scannerSensitive) badges.push('<span class="rg-badge scan">Scanner-sensitive</span>');
      return `<tr class="${badges.length ? "rg-hot" : ""}">
        <td>${index + 1}</td>
        <td>${esc(line.desc)}${line.descCn ? `<div class="hint">${esc(line.descCn)}</div>` : ""} ${badges.join(" ")}${uniqueNote(line.valueNote) ? `<div class="rg-value">${esc(uniqueNote(line.valueNote))}</div>` : ""}</td>
        <td>${esc(line.hs || "")}<div class="hint">${esc(line.hsHint || "")}</div></td>
        <td class="n">${f0(line.ctns)}</td>
        <td class="n">${f2(line.cbm)}</td>
        <td class="n">${f1(line.kg)}</td>
        <td class="n">${line.fob ? f2(line.fob) : "—"}</td>
      </tr>`;
    }).join("");
    paintCurrency();
    const fobHead = (result.currency && result.currency.code && result.currency.code !== "USD") ? ("FOB " + (result.currency.code === "CNY" ? "RMB" : result.currency.code)) : "FOB";
    $("#regroupTable").innerHTML = `<tr><th>#</th><th>Description</th><th>HS hint</th><th>CTNS</th><th>CBM</th><th>KG</th><th>${fobHead}</th></tr>${rows}
      <tr class="rg-total"><td></td><td>Total</td><td></td><td class="n">${f0(result.totals.ctns)}</td><td class="n">${f2(result.totals.cbm)}</td><td class="n">${f1(result.totals.kg)}</td><td class="n">${result.totals.fob ? f2(result.totals.fob) : "—"}</td></tr>`;
    $("#regroupNotes").textContent = [result.consolidationNote, result.canProceed === false ? "Proceed is blocked until the list is 20 lines or fewer. Ask Discuss First to merge compatible lines." : "", result.summary, result.fallbackReason || result.notice].filter(Boolean).join(" · ");
    const undoBtn = $("#regroupUndo");
    const resetBtn = $("#regroupReset");
    if (undoBtn) undoBtn.disabled = !undoStack.length;
    if (resetBtn) resetBtn.disabled = !originalLines.length;
    const proceedBtn = $("#regroupProceed");
    if (proceedBtn) proceedBtn.disabled = result.canProceed === false || (needsRate() && !rateConfirmed);
    $("#regroupChat").classList.toggle("hidden", !chatOpen);
    const preview = pendingPlan && pendingPlan.items && pendingPlan.items.length ? renderPreviewTable(pendingPlan) : "";
    $("#regroupChatLog").innerHTML = history.map((turn, index) => {
      const extra = turn.role === "assistant" && index === history.length - 1 ? preview : "";
      return `<div class="rg-msg ${turn.role}"><b>${turn.role === "user" ? "You" : "Assistant"}</b> ${renderChatText(turn.text)}${extra}</div>`;
    }).join("") || '<p class="hint">Ask to merge, split, rename, set an HS code, fold extra lines, or explain a total. The preview updates as soon as we agree a change.</p>';
  }

  function renderPreviewTable(plan) {
    const removed = (plan.itemsToRemove && plan.itemsToRemove.length) ? plan.itemsToRemove : (plan.items || []);
    const rows = removed.map((item) => {
      const lineNumber = item.lineNumber || "";
      const description = item.description || "";
      const kg = item.weightKg != null ? item.weightKg : item.kg;
      const foldInto = item.foldIntoDescription || item.target || item.action || "";
      return `<tr><td>${esc(lineNumber)}</td><td>${esc(description)}</td><td class="n">${f0(item.ctns)}</td><td class="n">${f2(item.cbm)}</td><td class="n">${f0(kg)}</td><td>${esc(foldInto)}</td></tr>`;
    }).join("");
    const label = (plan.pendingAction && plan.pendingAction.label) || "Remove and Update table";
    return `<table class="rg-table rg-preview"><tr><th>#</th><th>Item</th><th>CTNS</th><th>CBM</th><th>KG</th><th>Fold into</th></tr>${rows}</table><button type="button" id="regroupApplyPlan" class="primary">${esc(label)}</button>`;
  }

  function renderChatText(text) {
    const raw = String(text || "");
    const lines = raw.split(/\n/);
    const html = [];
    let table = [];
    const flushTable = () => {
      if (!table.length) return;
      const rows = table.filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line.replace(/\|/g, "")));
      html.push(`<table class="rg-table rg-preview">${rows.map((line, rowIndex) => {
        const cells = line.replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
        const tag = rowIndex === 0 ? "th" : "td";
        return `<tr>${cells.map((cell) => `<${tag}>${esc(cell)}</${tag}>`).join("")}</tr>`;
      }).join("")}</table>`);
      table = [];
    };
    lines.forEach((line) => {
      if (/^\s*\|.+\|\s*$/.test(line)) table.push(line);
      else {
        flushTable();
        if (line.trim()) html.push(`<div>${esc(line)}</div>`);
      }
    });
    flushTable();
    return html.join("") || esc(raw);
  }

  function dutyLine(line) {
    return {
      desc: line.descCn ? `${line.desc} / ${line.descCn}` : line.desc,
      desc_cn: line.descCn || "",
      hs: (line.hs || "").replace(/\D/g, "").slice(0, 8),
      qty: line.ctns || line.qty || 0,
      gw: line.kg || 0,
      cbm: line.cbm || 0,
      sqm: 0,
      invoice_fob: line.fob || 0,
      fob_mode: line.fob ? "invoice" : "perkg",
      fob: line.fob || 0,
      fob_rate: 0,
      duty: 0.25,
      spec: 0,
      exc_rate: 0,
      exc_amt: 0,
      basis: "kg",
      eip: 0,
    };
  }
  function looseLine(line) {
    const desc = `${line.desc} ${line.descCn || ""}`;
    const type = /machine|cutter|bender|carving|filling|dispenser|加油|机/i.test(desc) ? "Machinery" : "Loose Package";
    return { desc: line.descCn ? `${line.desc} / ${line.descCn}` : line.desc, type, units: line.ctns || 1, gw: line.kg || 0, cbm: line.cbm || 0, l: null, w: null, h: null, override: null };
  }

  function proceed() {
    if (!result || !result.lines.length) return;
    if (result.canProceed === false || result.lines.length > 20) {
      if (typeof toast === "function") toast("This ACD list has more than 20 lines. Regroup or merge down to 20 or fewer first.");
      return;
    }
    if (needsRate() && !rateConfirmed) {
      if (typeof toast === "function") toast("Confirm the invoice currency conversion rate before ACD.");
      paint();
      return;
    }
    if (loose) {
      if (typeof readDom === "function") readDom();
      job.lines = result.lines.map(looseLine);
      last = null;
      job._mfill = true;
      renderGrid();
      schedule(0);
      if ($("#lImpStatus")) $("#lImpStatus").textContent = `${result.file}: ${result.lines.length} regrouped lines imported · ${f0(result.totals.ctns)} CTNS · ${f2(result.totals.cbm)} CBM · ${f0(result.totals.kg)} kg. FOB can stay blank until ACD.`;
    } else {
      job.lines = result.lines.map(dutyLine);
      job.pl_total_gw = result.totals.kg;
      job.confirmations = {};
      const cur = invoiceCurrency();
      const q = quote();
      const kesUsd = calcKesUsd();
      if (cur !== "USD") {
        job.params.currency = cur;
        job.params.source_per_usd = q.sourcePerUsd;
        job.params.fx_usd = kesUsd;
        job.params.fx = Math.round(q.kesPerSource * 10000) / 10000;
        job.params.fx_confirmed = true;
        job.invoice_currency = cur;
        job.original_fob = result.totals.fob;
        job.conversion_rate = q.sourcePerUsd;
        const note = `Invoice ${cur} ${f2(result.totals.fob)}; 1 USD = ${q.sourcePerUsd} ${cur}; FOB USD ${f2(q.fobUsd)}; B6 KES/${cur} ${q.kesPerSource.toFixed(4)}; KES/USD ${kesUsd}.`;
        job.note = [job.note, note].filter(Boolean).join(" ");
      } else {
        job.params.currency = "USD";
        job.params.fx_usd = parseFloat(($("[data-p=fx]") && $("[data-p=fx]").value) || "130") || 130;
      }
      loadForm();
      renderGrid();
      scheduleCalc(0);
      if (typeof window.syncFxCurrencyUi === "function") window.syncFxCurrencyUi();
      if ($("#impStatus")) $("#impStatus").textContent = `${result.file}: ${result.lines.length} regrouped lines imported · GW ${f2(result.totals.kg)} kg · CBM ${f2(result.totals.cbm)} · FOB ${result.totals.fob ? ((cur !== "USD" ? (cur === "CNY" ? "RMB " : cur + " ") + f2(result.totals.fob) + " → USD " + f2(q.fobUsd) : "USD " + f2(result.totals.fob))) : "blank — type or estimate for ACD"}`;
    }
    if (typeof toast === "function") toast("Regrouped packing list imported. You can still edit every line.");
    $("#regroupPanel").classList.add("agreed");
    const check = $("#importCheck");
    if (check) { check.classList.add("hidden"); check.innerHTML = ""; }
  }

  function setRegroupButtons(disabled) {
    ["regroupBtn", "lRegroupBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = disabled;
    });
  }

  async function runRegroup(file, forcePreview) {
    if (!file) throw new Error("Upload a packing list first");
    if (regroupBusy) {
      if (statusEl()) statusEl().textContent = "Regrouping packing list…";
      return Boolean(result && (forcePreview || result.shouldPreview || result.messy));
    }
    regroupBusy = true;
    setRegroupButtons(true);
    lastFile = file;
    if (statusEl()) statusEl().textContent = "Regrouping packing list…";
    try {
      result = await postForm("/api/customs/packing-regroup", file);
      hideImportCheck();
      originalLines = clone(result.originalLines || result.lines || []);
      originalSnapshot = clone(result);
      previousValues = clone(result.previousValues || []);
      pendingRemoval = "";
      pendingPlan = null;
      undoStack = [];
      history = [];
      chatOpen = false;
      rateConfirmed = !(result.currency && result.currency.needsConfirm);
      sourcePerUsd = 0;
      paint();
      const preview = forcePreview || result.shouldPreview || result.messy;
      if (statusEl()) {
        statusEl().textContent = preview
          ? `${file.name}: AI regrouped ${result.lines.length} lines · ${f0(result.totals.ctns)} CTNS · ${f2(result.totals.cbm)} CBM · ${f0(result.totals.kg)} kg. Choose Proceed or Discuss First.`
          : `${file.name}: standard import is usable. You can still AI-regroup if the sheet looks messy.`;
      }
      return preview;
    } catch (error) {
      if (statusEl()) statusEl().textContent = error.message || "Could not regroup this packing list";
      throw error;
    } finally {
      regroupBusy = false;
      setRegroupButtons(false);
    }
  }

  window.PackingRegroup = {
    rememberFile(file) { lastFile = file; },
    async afterUpload(file, standard) {
      lastFile = file || lastFile;
      if (!lastFile || !/\.(xlsx|xlsm)$/i.test(lastFile.name || "")) return false;
      const lines = (standard && (standard.lines || (standard.chosen && standard.chosen.items))) || [];
      const amount = standard && standard.totals ? Number(standard.totals.amount || 0) : 0;
      const missingFob = !amount;
      const zero = !lines.length;
      try {
        const preview = await runRegroup(lastFile, zero || missingFob);
        return preview;
      } catch (error) {
        if (zero) throw error;
        return false;
      }
    },
    async regroupNow() {
      if (regroupBusy) {
        if (statusEl()) statusEl().textContent = "Regrouping packing list…";
        return;
      }
      const input = loose ? $("#lFile") : $("#plFile");
      const file = lastFile || (input && input.files && input.files[0]);
      if (!file) { if (typeof toast === "function") toast("Upload a packing list first"); return; }
      await runRegroup(file, true);
    },
    reset() {
      lastFile = null; result = null; originalLines = []; originalSnapshot = null; previousValues = []; pendingRemoval = ""; pendingPlan = null; undoStack = []; history = []; chatOpen = false;
      const box = panel();
      if (box) { box.classList.add("hidden"); box.classList.remove("agreed"); }
    },
  };

  document.addEventListener("click", async (event) => {
    const id = event.target && event.target.id;
    if (id === "regroupBtn" || id === "lRegroupBtn") {
      try { await window.PackingRegroup.regroupNow(); } catch (error) { if (statusEl()) statusEl().textContent = error.message; }
    }
    if (id === "regroupConfirmRate") {
      const src = $("#regroupSourceRate");
      const kes = $("#regroupKesUsd");
      sourcePerUsd = parseFloat(String((src && src.value) || "").replace(/,/g, "")) || 0;
      const kesUsd = parseFloat(String((kes && kes.value) || "").replace(/,/g, "")) || 0;
      if (!(sourcePerUsd > 0)) { if (typeof toast === "function") toast("Enter 1 USD = X in the invoice currency."); return; }
      if (!(kesUsd > 0)) { if (typeof toast === "function") toast("Enter the KES per USD rate used for freight."); return; }
      const fxUsd = document.querySelector("[data-p=fx_usd]");
      if (fxUsd) fxUsd.value = String(kesUsd);
      rateConfirmed = true;
      paint();
      return;
    }
    if (id === "regroupProceed") proceed();
    if (id === "regroupDiscuss") {
      chatOpen = true;
      paint();
      const input = $("#regroupChatInput");
      if (input) input.focus();
    }
    if (id === "regroupUndo") {
      if (!undoStack.length || !result) return;
      const previous = undoStack.pop();
      result = Object.assign({}, result, previous, { originalLines, previousValues });
      pendingPlan = null;
      pendingRemoval = "";
      history.push({ role: "assistant", text: "Undid the last list change." });
      paint();
    }
    if (id === "regroupReset") {
      if (!result || !originalSnapshot) return;
      undoStack.push({ lines: clone(result.lines), totals: clone(result.totals), highlights: clone(result.highlights), summary: result.summary, consolidationNote: result.consolidationNote, canProceed: result.canProceed });
      result = Object.assign({}, clone(originalSnapshot), { originalLines, previousValues });
      pendingPlan = null;
      pendingRemoval = "";
      history.push({ role: "assistant", text: "Reset the preview to the original regrouped packing list." });
      paint();
    }
    if (id === "regroupApplyPlan") {
      const input = $("#regroupChatInput");
      if (input) input.value = "Remove and Update table";
      const send = $("#regroupSend");
      if (send) send.click();
      return;
    }
    if (id === "regroupSend") {
      const input = $("#regroupChatInput");
      const message = (input && input.value || "").trim();
      if (!message || !result) return;
      history.push({ role: "user", text: message });
      input.value = "";
      paint();
      try {
        const snapshot = { lines: clone(result.lines), totals: clone(result.totals), highlights: clone(result.highlights), summary: result.summary, consolidationNote: result.consolidationNote, canProceed: result.canProceed };
        const data = await postJson("/api/customs/packing-regroup/discuss", {
          message,
          lines: result.lines,
          originalLines,
          previousValues,
          pendingRemoval,
          pendingPlan,
          sheets: result.sheets,
          history,
          file: result.file,
          currency: result.currency || null,
          sourcePerUsd: sourcePerUsd || 0,
          kesPerUsd: calcKesUsd(),
        });
        if (data.changed) undoStack.push(snapshot);
        result = Object.assign({}, result, data, { originalLines: data.originalLines || originalLines, previousValues: data.previousValues || previousValues });
        if (data.originalLines) originalLines = clone(data.originalLines);
        if (data.previousValues) previousValues = clone(data.previousValues);
        pendingRemoval = data.pendingRemoval || "";
        pendingPlan = data.pendingPlan || (data.itemsToRemove && data.itemsToRemove.length ? { items: data.itemsToRemove, itemsToRemove: data.itemsToRemove, pendingAction: data.pendingAction } : null);
        const spoken = data.fallbackReason ? `${data.reply || "Updated."} (${data.fallbackReason})` : (data.reply || "Updated.");
        history.push({ role: "assistant", text: spoken });
        paint();
      } catch (error) {
        history.push({ role: "assistant", text: error.message });
        paint();
      }
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target && event.target.id === "regroupChatInput" && !event.shiftKey) {
      event.preventDefault();
      const btn = $("#regroupSend");
      if (btn) btn.click();
    }
  });
})();
