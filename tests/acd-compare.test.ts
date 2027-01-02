import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { buildComparison, comparisonFromCrossCheck, comparisonFromDutyJob, comparisonsFromImport, matchesComparison } from "../src/lib/acd-compare";
import { calcDuty } from "../src/lib/duty/engine";

const saved: Record<string, unknown>[] = [];

vi.mock("@/lib/prisma", () => ({
  prisma: {
    acdComparison: {
      findUnique: vi.fn(async ({ where }: { where: { contentKey: string } }) => saved.find((row) => row.contentKey === where.contentKey) || null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> & { lines: { create: unknown[] } } }) => {
        saved.push({ ...data, recordDate: data.recordDate ?? null, lines: data.lines.create });
        return data;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = saved.find((item) => item.id === where.id);
        if (row) Object.assign(row, data);
        return row;
      }),
      findMany: vi.fn(async () => saved.map((row) => ({ ...row, lines: Array.isArray(row.lines) ? row.lines : [] }))),
    },
  },
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/price-check", () => ({ adviseComparison: vi.fn(async () => undefined) }));
vi.mock("@/server/acd-compare", async () => {
  const actual = await vi.importActual<typeof import("../src/server/acd-compare")>("../src/server/acd-compare");
  return { ...actual, saveComparisons: vi.fn(actual.saveComparisons) };
});

const rail = {
  consignee: "APO STEEL",
  clientGroup: "APO",
  reference: "APO 10X20FT",
  sourceLabel: "preview",
  params: { fx: 130, freight: 800, vat: 0.16 },
  lines: [
    { description: "RAIL STEEL", hsCode: "73021000", grossKg: 20000, duty: 0, originalFobUsd: 18000, acdFobUsd: 11000 },
    { description: "RAIL STEEL FISH PLATE", hsCode: "73029000", grossKg: 2000, duty: 0.1, originalFobUsd: 4000, acdFobUsd: 2500 },
  ],
};

describe("ACD vs original", () => {
  beforeEach(() => {
    saved.length = 0;
  });

  it("recomputes ACD duty with UNIT excise multiplied by quantity", () => {
    const params = { fx: 130, freight: 0, vat: 0.16 };
    const unit = calcDuty(params, [{ qty: 200, gw: 5000, fob: 800, duty: 0.25, excAmt: 500, basis: "UNIT" }]);
    const weight = calcDuty(params, [{ qty: 200, gw: 5000, fob: 800, duty: 0.25, excAmt: 500, basis: "kg" }]);
    const row = buildComparison({
      consignee: "GLASS CO",
      clientGroup: "GLASS",
      reference: "GLASS 1X20FT",
      params,
      lines: [{ description: "GLASS", hsCode: "70052900", grossKg: 5000, qty: 200, duty: 0.25, excAmt: 500, basis: "UNIT", originalFobUsd: 1200, acdFobUsd: 800 }],
    });
    expect(unit.lines[0].excise).toBe(100000);
    expect(row?.lines[0].acdDutyKes).toBe(Math.round(unit.lines[0].total));
    expect(row?.lines[0].acdDutyKes).not.toBe(Math.round(weight.lines[0].total));
    expect(unit.lines[0].vat).toBeCloseTo(0.16 * (unit.lines[0].cvKes + unit.lines[0].duty + 100000), 6);
  });

  it("builds a shipment comparison and finds it by consignee and reference", () => {
    const row = buildComparison(rail);
    expect(row?.reference).toBe("APO 10X20FT");
    expect(row?.fobCutPct).toBeGreaterThan(30);
    expect(row?.steep).toBe(true);
    expect(row?.lines).toHaveLength(2);
    expect(matchesComparison(row!, "APO STEEL")).toBe(true);
    expect(matchesComparison(row!, "APO 10X20FT")).toBe(true);
    expect(matchesComparison(row!, "rail steel")).toBe(true);
    expect(matchesComparison(row!, "73021000")).toBe(true);
  });

  it("captures a reduced duty calculator job and a cross check paired with the invoice", () => {
    const job = comparisonFromDutyJob({
      id: "JOB-APO",
      header: { consignee: "APO STEEL", bl: "APO", containers: "10X20FT" },
      params: { fx: 130, freight: 800, vat: 0.16 },
      lines: [{ desc: "RAIL STEEL", hs: "73021000", gw: 20000, invoice_fob: 18000, fob: 11000, duty: 0 }],
    });
    expect(job?.sourceLabel).toBe("ERP Duty Calculator");
    expect(job?.originalFobUsd).toBe(18000);
    expect(job?.acdFobUsd).toBe(11000);

    const checked = comparisonFromCrossCheck({
      header: { consignee: "APO STEEL", bl: "APO", containers: "10X20FT" },
      params: { fx: 130, freight: 800, vat: 0.16 },
      lines: [{ no: 1, desc: "RAIL STEEL", hs: "73021000", inputs: { gw: 20000, fob: 11000, duty: 0 }, cells: [{ key: "total", sheet: 400000 }] }],
    }, { lines: [{ desc: "RAIL STEEL", hs: "73021000", invoice_fob: 18000, fob: 11000 }] });
    expect(checked?.sourceLabel).toBe("ERP Cross Check ACD");
    expect(checked?.lines[0].originalFobUsd).toBe(18000);
    expect(checked?.lines[0].acdDutyKes).toBe(400000);
  });

  it("drops a mismatched HS line, saves a matching line, and leaves an older shipment untouched", async () => {
    const { saveComparisons } = await import("../src/server/acd-compare");
    const dropped = await saveComparisons([{
      consignee: "APO STEEL",
      reference: "BAD HS",
      lines: [{ description: "Chemical staple fiber", hsCode: "55129900", grossKg: 80, originalFobUsd: 400, acdFobUsd: 200 }],
    }]);
    expect(dropped.saved).toBe(0);
    expect(dropped.skippedMismatch).toBe(1);
    expect(saved).toHaveLength(0);

    const first = await saveComparisons([rail]);
    expect(first.saved).toBe(1);
    const revised = await saveComparisons([{ ...rail, lines: rail.lines.map((line) => ({ ...line, acdFobUsd: (line.acdFobUsd || 0) - 100 })) }]);
    expect(revised.saved).toBe(0);
    expect(revised.skippedDuplicate).toBe(1);
    expect(saved).toHaveLength(1);
    expect(saved[0].reference).toBe("APO 10X20FT");
    expect(saved[0].acdFobUsd).toBe(13500);
  });

  it("keeps the first Cross Check row when WhatsApp later sends the same shipment with a different filename", async () => {
    const { comparisonFromCrossCheck, comparisonsFromImport } = await import("../src/lib/acd-compare");
    const { saveComparisons } = await import("../src/server/acd-compare");
    const cross = comparisonFromCrossCheck({
      file: "KINGTOP 7X40FT 23.12.26 KNY-WH2026-007.pdf",
      lines: [
        { no: 1, desc: "Angle steel", hs: "72169900", inputs: { gw: 42000, fob: 18000 } },
        { no: 2, desc: "Steel pipe", hs: "73049000", inputs: { gw: 41840, fob: 19000 } },
        { no: 3, desc: "Fabricated components", hs: "73089099", inputs: { gw: 42000, fob: 21000 } },
        { no: 4, desc: "Equipment accessories", hs: "84229000", inputs: { gw: 42000, fob: 22000 } },
      ],
    }, { noInvoice: true, packingLines: [{ desc: "STEEL PIPE", gw: 167840 }] });
    const first = await saveComparisons([cross]);
    expect(first.created).toBe(1);
    const originalComment = String(saved[0].comment);
    const originalReference = String(saved[0].reference);
    const later = comparisonsFromImport({
      comparisons: [{
        consignee: "KINGTOP",
        client: "KINGTOP",
        reference: "KINGTOP-7X40-KNY-WH2026-007",
        noInvoice: true,
        comment: "WhatsApp rewrite that must be ignored",
        lines: [
          { description: "Angle steel", hsCode: "72169900", grossKg: 42000, acdFobUsd: 18000 },
          { description: "Steel pipe", hsCode: "73049000", grossKg: 41840, acdFobUsd: 19000 },
          { description: "Fabricated components", hsCode: "73089099", grossKg: 42000, acdFobUsd: 21000 },
          { description: "Equipment accessories", hsCode: "84229000", grossKg: 42000, acdFobUsd: 22000 },
        ],
      }],
    });
    const second = await saveComparisons(later);
    expect(second.saved).toBe(0);
    expect(second.skippedDuplicates).toBe(1);
    expect(second.duplicates[0]?.keptReference).toBe(originalReference);
    expect(saved).toHaveLength(1);
    expect(saved[0].comment).toBe(originalComment);
    expect(saved[0].reference).toBe(originalReference);
  });

  it("lets an admin import comparisons and refuses everyone else", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const { POST } = await import("../src/app/api/customs/previous-values/comparisons/import/route");
    const body = { comparisons: [rail] };
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CUSTOMS"]));
    const denied = await POST(new Request("http://local/api/customs/previous-values/comparisons/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect(denied.status).toBe(403);

    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"]));
    const ok = await POST(new Request("http://local/api/customs/previous-values/comparisons/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, saved: 1 });
    expect(comparisonsFromImport(body)).toHaveLength(1);
  });

  it("saves a Cross Check packing-list comparison and exports the comment", async () => {
    const { comparisonFromCrossCheck } = await import("../src/lib/acd-compare");
    const { saveComparisons } = await import("../src/server/acd-compare");
    const row = comparisonFromCrossCheck({
      file: "KINGTOP 7X40FT 23.12.26 KNY-WH2026-007.pdf",
      lines: [
        { no: 1, desc: "Angle steel", hs: "72169900", inputs: { gw: 42000, fob: 18000 } },
        { no: 2, desc: "Steel pipe", hs: "73049000", inputs: { gw: 41840, fob: 19000 } },
        { no: 3, desc: "Fabricated components", hs: "73089099", inputs: { gw: 42000, fob: 21000 } },
        { no: 4, desc: "Equipment accessories", hs: "84229000", inputs: { gw: 42000, fob: 22000 } },
      ],
    }, {
      noInvoice: true,
      packingLines: [{ desc: "STEEL PIPE", gw: 167840 }],
    });
    const savedResult = await saveComparisons([row]);
    expect(savedResult.saved).toBe(1);
    expect(saved[0].comment).toContain("Weights appear made up/split");
    expect(saved[0].reference).toContain("KINGTOP 7X40");

    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"]));
    const { GET } = await import("../src/app/api/customs/previous-values/comparisons/export/route");
    const csv = await GET(new Request("http://local/api/customs/previous-values/comparisons/export?format=csv&q=KINGTOP%207X40"));
    expect(csv.status).toBe(200);
    const text = await csv.text();
    expect(text.split("\n")[0]).toContain("Comment");
    expect(text).toContain("Weights appear made up/split");
  });
});
