import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { buildComparison, comparisonFromCrossCheck, comparisonFromDutyJob, comparisonsFromImport, matchesComparison } from "../src/lib/acd-compare";

const saved: { contentKey: string; consignee: string; reference: string; lines: unknown[] }[] = [];

vi.mock("@/lib/prisma", () => ({
  prisma: {
    acdComparison: {
      findUnique: vi.fn(async ({ where }: { where: { contentKey: string } }) => saved.find((row) => row.contentKey === where.contentKey) || null),
      create: vi.fn(async ({ data }: { data: { contentKey: string; consignee: string; reference: string; lines: { create: unknown[] } } }) => {
        saved.push({ contentKey: data.contentKey, consignee: data.consignee, reference: data.reference, lines: data.lines.create });
        return data;
      }),
      findMany: vi.fn(async () => []),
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
});
