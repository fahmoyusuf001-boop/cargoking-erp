import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { shippingDuePdf } from "../src/lib/shipping-due-pdf";
import {
  amountChangeResetsApproval,
  containerCell,
  dueClientSummary,
  dueShippingLineSummary,
  dueSettlement,
  dueTotals,
  nextScdNumber,
  pickDueLines,
  selectionLabel,
  shippingClearedLines,
  shippingDueLines,
  shippingLineLabel,
  type DueChargeInput,
  type DueLine,
} from "../src/lib/shipping-due";
import { canPrintShippingDue, canSeeShippingDue } from "../src/server/shipping-due";
import { makePrincipal } from "../src/lib/permissions";

const base = (over: Partial<DueChargeInput> = {}): DueChargeInput => ({
  id: "p1",
  blId: "bl1",
  consignee: "HIGHPOINT",
  client: "KAISH",
  blNumber: "BL1",
  goods: "Steel pipes",
  shippingLine: "MSC",
  containers: [{ size: "40FT", number: "MSCU1" }, { size: "40FT", number: "MSCU2" }],
  charge: "DO payment",
  approvedBy: "Wanjiku",
  approvedAt: "2026-12-10T08:00:00.000Z",
  currency: "USD",
  amount: 100,
  doPaid: false,
  ...over,
});

describe("shipping charges due", () => {
  it("lists approved unpaid charges and drops a single charge once DO Paid is ticked", () => {
    const open = shippingDueLines([base()], null, 135);
    expect(open).toHaveLength(1);
    expect(open[0].usd).toBe(100);
    expect(open[0].ksh).toBe(13500);
    expect(open[0].flag).toBe("");
    expect(shippingDueLines([base({ doPaid: true })], null, 135)).toHaveLength(1);
    expect(shippingDueLines([base({ doPaid: true, popAttached: true })], null, 135)).toEqual([]);
    const cleared = shippingClearedLines([base({ doPaid: true, popAttached: true, paidAt: "2026-12-10 20:20", paidBy: "Asha", popId: "file-1", popName: "pop.pdf" })], 135);
    expect(cleared).toHaveLength(1);
    expect(cleared[0].paidBy).toBe("Asha");
    expect(cleared[0].popId).toBe("file-1");
  });

  it("flags a BL that appears twice and a charge approved after DO Paid", () => {
    const lines = shippingDueLines(
      [base(), base({ id: "p2", amount: 40, currency: "KSH" }), base({ id: "p3", blId: "bl2", blNumber: "BL2", doPaid: true }), base({ id: "p4", blId: "bl2", blNumber: "BL2", doPaid: true })],
      null,
      135,
    );
    expect(lines.map((line) => line.id)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(lines[0].flag).toMatch(/more than once/);
    expect(lines[2].flag).toMatch(/DO Paid/);
    expect(lines[1].usd).toBeCloseTo(40 / 135, 2);
    expect(containerCell(base().containers)).toBe("2 x 40FT: MSCU1, MSCU2");
    const totals = dueTotals(lines);
    expect(totals.usd).toBeGreaterThan(0);
    expect(totals.ksh).toBeGreaterThan(0);
  });

  it("keeps an unpaid extra charge after the shipping delivery order is paid", () => {
    const settled = dueSettlement({ kind: "EXTRA", paidAmount: null, shippingPaid: true, ownPop: false, shippingPop: true });
    expect(settled).toEqual({ doPaid: false, popAttached: false });
    const lines = shippingDueLines([
      base({ id: "do", doPaid: true, popAttached: true }),
      base({ id: "extra", charge: "ADDITIONAL · Detention", amount: 12597, doPaid: settled.doPaid, popAttached: settled.popAttached }),
    ], null, 135);
    expect(lines.map((line) => line.id)).toEqual(["extra"]);
    expect(lines[0].charge).toBe("ADDITIONAL · Detention");
    expect(lines[0].usd).toBe(12597);
    expect(lines[0].flag).toBe("");
    const paidExtra = dueSettlement({ kind: "EXTRA", paidAmount: 12597, shippingPaid: true, ownPop: true, shippingPop: true });
    expect(shippingDueLines([
      base({ id: "do", doPaid: true, popAttached: true }),
      base({ id: "extra", doPaid: paidExtra.doPaid, popAttached: paidExtra.popAttached }),
    ], null, 135)).toEqual([]);
  });

  it("filters by approval date and numbers printouts", () => {
    expect(shippingDueLines([base()], "2026-12-09", 135)).toEqual([]);
    expect(shippingDueLines([base()], "2026-12-10", 135)).toHaveLength(1);
    expect(nextScdNumber(2026, [])).toBe("SCD-2026-0001");
    expect(nextScdNumber(2026, ["SCD-2026-0001", "SCD-2025-0009"])).toBe("SCD-2026-0002");
  });

  it("sends an edited approved amount back for approval", () => {
    expect(amountChangeResetsApproval("APPROVED", 100, "USD", 120, "USD")).toBe(true);
    expect(amountChangeResetsApproval("APPROVED", 100, "USD", 100, "USD")).toBe(false);
    expect(amountChangeResetsApproval("PENDING", 100, "USD", 120, "USD")).toBe(false);
  });

  it("lets Accounts, Admin and Super Admin see the report", () => {
    expect(canSeeShippingDue(makePrincipal(["ACCOUNTANT"]))).toBe(true);
    expect(canSeeShippingDue(makePrincipal(["OWNER"]))).toBe(true);
    expect(canSeeShippingDue(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canSeeShippingDue(makePrincipal(["UPDATES"]))).toBe(false);
    expect(canSeeShippingDue(makePrincipal(["DELIVERY"]))).toBe(false);
    expect(canPrintShippingDue(makePrincipal(["DELIVERY"]))).toBe(true);
    expect(canPrintShippingDue(makePrincipal(["ACCOUNTANT"]))).toBe(true);
    expect(canPrintShippingDue(makePrincipal(["OWNER"]))).toBe(true);
    expect(canPrintShippingDue(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canPrintShippingDue(makePrincipal(["UPDATES"]))).toBe(false);
  });

  it("prints a selected subset with its own total", async () => {
    const lines = shippingDueLines([
      base({ id: "a", amount: 100, client: "KAISH" }),
      base({ id: "b", blId: "bl2", blNumber: "BL2", amount: 50, client: "SUMMER", shippingLine: "maersk" }),
      base({ id: "c", blId: "bl3", blNumber: "BL3", amount: 25.5, client: "ORIENT", shippingLine: "MEARSK" }),
      base({ id: "d", blId: "bl4", blNumber: "BL4", amount: 999, client: "SMART" }),
    ], null, 135);
    const picked = pickDueLines(lines, ["c", "a", "missing", "b"]);
    expect(picked.map((line) => line.blNumber)).toEqual(["BL3", "BL1", "BL2"]);
    const totals = dueTotals(picked);
    expect(totals).toEqual({ usd: 175.5, ksh: 23692.5 });
    expect(dueClientSummary(picked).reduce((sum, row) => sum + row.usd, 0)).toBe(175.5);
    expect(selectionLabel(picked.length, totals.usd, totals.ksh)).toMatch(/^3 selected - USD 175\.50 \/ KSh 23,692\.50$/);
    const pdf = await shippingDuePdf({
      number: "SCD-2026-0017",
      printedAt: "14 Dec 2026, 14:40",
      printedBy: "Najma",
      fxRate: 135,
      fxRateOn: "2026-12-14",
      lines: picked,
      totalUsd: totals.usd,
      totalKsh: totals.ksh,
      subtitle: "Selected for payment - 14/12/2026",
    });
    const dir = mkdtempSync(join(tmpdir(), "scd-sel-"));
    const file = join(dir, "selected.pdf");
    writeFileSync(file, pdf);
    const printed = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    expect(printed).toMatch(/Selected for payment - 14\/12\/2026/);
    expect(printed).toMatch(/175\.50/);
    expect(printed).toMatch(/23,692\.50/);
    expect(printed).not.toMatch(/BL4|999\.00/);
    expect(printed).toMatch(/MAERSK\s+2/);
  });

  it("summarises SCD-2026-0013 by client and groups shipping lines", () => {
    const row = (id: string, client: string, usd: number, shippingLine: string): DueLine => ({
      ...base({ id, blId: id, blNumber: id, client, shippingLine, amount: usd }),
      containersLabel: "1 x 40FT: X",
      usd,
      ksh: Math.round(usd * 135 * 100) / 100,
      flag: "",
    });
    const lines = [
      ...Array.from({ length: 20 }, (_, index) => row(`k${index}`, "KAISH", 1000, index % 2 ? "maersk" : "MEARSK")),
      row("k20", "KAISH", 1430.2, "eve"),
      row("s1", "SUMMER", 447.1, "EVE"),
      row("s2", "SUMMER", 447.1, "EVERGREEN"),
      row("o1", "ORIENT", 337.7, "pil"),
      row("o2", "ORIENT", 337.7, ""),
    ];
    expect(dueClientSummary(lines)).toEqual([
      { label: "KAISH", files: 21, usd: 21430.2, ksh: 2893077 },
      { label: "SUMMER", files: 2, usd: 894.2, ksh: 120717 },
      { label: "ORIENT", files: 2, usd: 675.4, ksh: 91179 },
    ]);
    const clients = dueClientSummary(lines);
    const clientTotals = dueTotals(lines);
    expect(clients.reduce((sum, item) => sum + item.files, 0)).toBe(25);
    expect(clients.reduce((sum, item) => sum + item.usd, 0)).toBeCloseTo(clientTotals.usd, 2);
    expect(clients.reduce((sum, item) => sum + item.ksh, 0)).toBeCloseTo(clientTotals.ksh, 2);
    expect(clientTotals).toEqual({ usd: 22999.8, ksh: 3104973 });
    expect(shippingLineLabel("maersk")).toBe("MAERSK");
    expect(shippingLineLabel("MEARSK")).toBe("MAERSK");
    expect(shippingLineLabel("eve")).toBe("EVERGREEN");
    expect(shippingLineLabel("pil")).toBe("PIL");
    expect(shippingLineLabel("")).toBe("—");
    expect(shippingLineLabel("—")).toBe("—");
    const byLine = dueShippingLineSummary(lines);
    expect(byLine.find((item) => item.label === "MAERSK")?.files).toBe(20);
    expect(byLine.find((item) => item.label === "EVERGREEN")?.files).toBe(3);
    expect(byLine.find((item) => item.label === "PIL")?.files).toBe(1);
    expect(byLine.find((item) => item.label === "—")?.files).toBe(1);
    expect(byLine[0].usd).toBeGreaterThanOrEqual(byLine[1].usd);
  });

  it("prints a plain PDF without letterhead", async () => {
    const lines = shippingDueLines([base()], null, 135);
    const pdf = await shippingDuePdf({
      number: "SCD-2026-0001",
      printedAt: "10 Dec 2026, 12:00",
      printedBy: "Wanjiku",
      fxRate: 135,
      fxRateOn: "2026-12-10",
      lines,
      totalUsd: 100,
      totalKsh: 13500,
    });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text).not.toMatch(/Power Beyond Cargo|letterhead/i);
  });

  it("prints the summary on the same page when the list is short", async () => {
    const lines = shippingDueLines([base({ shippingLine: "maersk" }), base({ id: "p2", blId: "bl2", blNumber: "BL2", client: "SUMMER", shippingLine: "MEARSK", amount: 40 })], null, 135);
    const totals = dueTotals(lines);
    const pdf = await shippingDuePdf({
      number: "SCD-2026-0013",
      printedAt: "14 Dec 2026, 11:53",
      printedBy: "AYG",
      fxRate: 135,
      fxRateOn: "2026-12-14",
      lines,
      totalUsd: totals.usd,
      totalKsh: totals.ksh,
    });
    const dir = mkdtempSync(join(tmpdir(), "scd-"));
    const file = join(dir, "scd.pdf");
    writeFileSync(file, pdf);
    const printed = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    const pages = printed.split("\f").filter((page) => page.trim());
    expect(pages).toHaveLength(1);
    const summary = printed.slice(printed.indexOf("Summary"));
    expect(summary).toMatch(/By client/);
    expect(summary).toMatch(/By shipping line/);
    expect(summary).toMatch(/MAERSK\s+2/);
    expect(summary).not.toMatch(/MEARSK|maersk/);
  });
});
