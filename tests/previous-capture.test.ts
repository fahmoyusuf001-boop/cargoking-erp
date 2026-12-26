import { beforeEach, describe, expect, it, vi } from "vitest";
import { calcDuty } from "../src/lib/duty/engine";
import { rowsFromCrossCheck, rowsFromDutyJob, rowsFromIdf, rowsFromJson } from "../src/lib/previous-capture";

const saved: Record<string, unknown>[] = [];

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    previousValue: {
      findMany: vi.fn(async () => saved.map((row) => ({ ...row }))),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
        const index = saved.findIndex((row) => row.rowId === create.rowId);
        if (index >= 0) saved[index] = { ...saved[index], ...create };
        else saved.push(create);
        return create;
      }),
    },
  },
}));

describe("previous value capture", () => {
  beforeEach(() => {
    saved.length = 0;
  });

  it("builds deterministic duty calculator rows and skips blank lines", () => {
    const job = {
      id: "JOB1",
      header: { consignee: "KAISH", supplier: "MILL", bl: "BL99", containers: "2X40FT", date: "2026-12-01" },
      params: { fx: 130, freight: 100, vat: 0.16 },
      lines: [
        { desc: "", hs: "", qty: 0, gw: 0, fob: 0, duty: 0.25 },
        { desc: "TOTAL", hs: "72107000", qty: 1, gw: 10, fob: 5, duty: 0.25 },
        { desc: "steel coil", hs: "72107000", qty: 2, gw: 1000, fob: 500, duty: 0.25, exc_rate: 0 },
      ],
    };
    const first = rowsFromDutyJob(job);
    const second = rowsFromDutyJob(job);
    expect(first).toHaveLength(1);
    expect(first[0].rowId).toBe(second[0].rowId);
    expect(first[0].rowId).toBe("ERP-ACD-JOB1-3-72107000");
    expect(first[0].kind).toBe("ACD");
    expect(first[0].sourceLabel).toBe("ERP Duty Calculator");
    expect(first[0].importDutyPct).toBe(25);
    expect(first[0].searchText).toContain("steel coil");
    expect(first[0].searchText).toContain("kaish");
    expect(first[0].searchText).toContain("bl99");
    expect(JSON.stringify(first)).not.toMatch(/pdf|xlsx|image\/|base64/i);
  });

  it("saves UNIT excise as rate times quantity, including VAT and the payable total", () => {
    const line = { desc: "GLASS", hs: "70052900", qty: 200, gw: 5000, fob: 1000, duty: 0.25, exc_amt: 500, basis: "UNIT" };
    const params = { fx: 130, freight: 3000, vat: 0.16, idf: 0.045, global_spec: 0, mss: 1.5 };
    const unit = calcDuty({ fx: 130, freight: 3000, vat: 0.16, idf: 0.045, globalSpec: 0, mss: 1.5 }, [{ ...line, excAmt: 500 }]);
    const weight = calcDuty({ fx: 130, freight: 3000, vat: 0.16, idf: 0.045, globalSpec: 0, mss: 1.5 }, [{ ...line, excAmt: 500, basis: "kg" }]);
    const rows = rowsFromDutyJob({ id: "GLASS1", header: { consignee: "GLASS CO", bl: "GLASS1" }, params, lines: [line] });
    expect(unit.lines[0].excise).toBe(100000);
    expect(rows[0].lineTaxesKes).toBeCloseTo(unit.lines[0].total, 6);
    expect(rows[0].templatePayableKes).toBeCloseTo(unit.totals.total, 6);
    expect(rows[0].lineTaxesKes).not.toBeCloseTo(weight.lines[0].total, 2);
    expect(unit.lines[0].vat).toBeCloseTo(0.16 * (unit.lines[0].cvKes + unit.lines[0].duty + 100000), 6);
  });

  it("builds cross check and IDF rows with stable ids", () => {
    const cross = rowsFromCrossCheck({
      file: "sheet.xlsx",
      header: { bl: "BL77", consignee: "AYG", supplier: "SELLER" },
      sheet_total: 1200,
      lines: [
        { no: 1, desc: "POLYESTER FIBER", hs: "55032000", inputs: { qty: 1, gw: 20, fob: 10, duty: 0, exc_rate: 0 }, cells: [{ key: "cv_usd", sheet: 12 }, { key: "total", sheet: 40 }] },
        { no: 2, desc: "", hs: "", inputs: {} },
      ],
    });
    expect(cross).toHaveLength(1);
    expect(cross[0].rowId).toBe("ERP-CC-BL77-1-55032000");
    expect(cross[0].sourceLabel).toBe("ERP Cross Check ACD");
    expect(cross[0].customsValueUsd).toBe(12);
    expect(rowsFromCrossCheck({ file: "sheet.xlsx", header: { bl: "BL77" }, lines: [{ no: 1, desc: "POLYESTER FIBER", hs: "55032000", inputs: { duty: 0 } }] })[0].rowId).toBe(cross[0].rowId);

    const idf = rowsFromIdf({
      idf: { idf_no: "26NBO123", importer: "KAISH", seller: "MILL" },
      items: [{ no: 1, desc: "CHEMICAL FIBRE STAPLE", hs: "55129900", qty: 4, net: 80, fob: 40 }],
    });
    expect(idf[0].kind).toBe("IDF");
    expect(idf[0].rowId).toBe("ERP-IDF-26NBO123-1-55129900");
    expect(idf[0].idfNo).toBe("26NBO123");
    expect(idf[0].consignee).toBe("KAISH");
    expect(idf[0].supplier).toBe("MILL");
    expect(idf[0].sourceLabel).toBe("ERP Confirm IDF Duty");
    expect(idf[0].searchText).toContain("26nbo123");
  });

  it("upserts the same row id in place and stores no document bytes", async () => {
    const { savePreviousRows } = await import("../src/server/previous-values");
    const rows = rowsFromDutyJob({
      id: "JOB2",
      header: { consignee: "KAISH", bl: "BL1" },
      lines: [{ desc: "steel coil", hs: "72107000", qty: 1, gw: 100, fob: 50, duty: 0.25 }],
    });
    await savePreviousRows(rows);
    await savePreviousRows(rows.map((row) => ({ ...row, description: "steel coil updated", searchText: "steel coil updated" })));
    expect(saved).toHaveLength(1);
    expect(saved[0].description).toBe("steel coil updated");
    expect(Object.keys(saved[0]).some((key) => /file|pdf|blob|bytes|document/i.test(key))).toBe(false);
  });

  it("drops HS description mismatches and skips a repeated record under a new row id", async () => {
    const { savePreviousRows } = await import("../src/server/previous-values");
    const { rowsFromJson } = await import("../src/lib/previous-capture");
    const mismatched = rowsFromJson({
      rows: [{ rowId: "BAD1", kind: "ACD", description: "Chemical staple fiber", hsCode: "55129900", reference: "BL-BAD", fobUsd: 40, grossKg: 80, importDutyPct: 25 }],
    });
    const dropped = await savePreviousRows(mismatched);
    expect(dropped.saved).toBe(0);
    expect(dropped.skippedMismatch).toBe(1);
    expect(saved).toHaveLength(0);

    const valid = rowsFromJson({
      rows: [{ rowId: "GOOD1", kind: "ACD", description: "POLYESTER FIBER", hsCode: "55032000", reference: "BL-OK", fobUsd: 10, grossKg: 20, importDutyPct: 0, sourceLabel: "first.xlsx" }],
    });
    const written = await savePreviousRows(valid);
    expect(written.saved).toBe(1);
    expect(saved).toHaveLength(1);
    expect(saved[0].hsCode).toBe("55032000");

    const repeat = rowsFromJson({
      rows: [{ rowId: "GOOD2", kind: "ACD", description: "polyester fiber", hsCode: "5503.20.00", reference: "BL-OK", fobUsd: 10, grossKg: 20, importDutyPct: 0, sourceLabel: "second-file.xlsx" }],
    });
    const skipped = await savePreviousRows(repeat);
    expect(skipped.saved).toBe(0);
    expect(skipped.skippedDuplicate).toBe(1);
    expect(saved).toHaveLength(1);
    expect(saved[0].rowId).toBe("GOOD1");
  });

  it("accepts structured JSON rows and ignores file-like payloads", () => {
    const rows = rowsFromJson({
      rows: [
        { rowId: "WA1", kind: "ACD", description: "polyester fiber", hsCode: "55032000", consigneeName: "KAISH", supplier: "MILL", reference: "BL5" },
        { rowId: "WA2", description: "", hsCode: "55032000" },
        { file: "invoice.pdf", bytes: "AAAA" },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].rowId).toBe("WA1");
    expect(rows[0].searchText).toContain("polyester fiber");
    expect(rows[0].consignee).toBe("KAISH");
  });
});
