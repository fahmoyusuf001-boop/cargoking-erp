import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { makePrincipal } from "../src/lib/permissions";
import { AI_KEY_MISSING_NOTICE } from "../src/lib/duty/ai-plan";

const prismaWrite = vi.fn();
const rememberPreviousRows = vi.fn();
const rememberComparisons = vi.fn();
const saveCustomsJob = vi.fn();

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: new Proxy({}, { get: () => prismaWrite }),
}));
vi.mock("@/server/previous-values", () => ({ rememberPreviousRows: (...args: unknown[]) => rememberPreviousRows(...args) }));
vi.mock("@/server/acd-compare", () => ({ rememberComparisons: (...args: unknown[]) => rememberComparisons(...args) }));
vi.mock("@/server/customs", () => ({ saveCustomsJob: (...args: unknown[]) => saveCustomsJob(...args) }));

const LINES = [
  { desc: "PIPE THREADING MACHINE", hs: "84597000", qty: 1, gw: 2600, cbm: 4.2, fob: 8400 },
  { desc: "OFFICE FURNITURE SET", hs: "94036000", qty: 12, gw: 2200, cbm: 18, fob: 3600 },
  { desc: "PLYWOOD BOARDS", hs: "44123300", qty: 80, gw: 6400, cbm: 22, fob: 4100 },
];

async function packingFile() {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Packing");
  sheet.addRow(["Description", "HS code", "Qty", "Gross weight", "CBM", "FOB USD"]);
  for (const line of LINES) sheet.addRow([line.desc, line.hs, line.qty, line.gw, line.cbm, line.fob]);
  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  return new File([buffer], "mixed-packing-list.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

describe("packing list planner API", () => {
  beforeEach(() => {
    prismaWrite.mockReset();
    rememberPreviousRows.mockReset();
    rememberComparisons.mockReset();
    saveCustomsJob.mockReset();
    delete process.env.OPENAI_API_KEY;
    delete process.env.XAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    vi.unstubAllGlobals();
  });

  it("rejects unsigned and non-customs users", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const { POST } = await import("../src/app/api/customs/ai-plan/route");
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    const unsigned = await POST(new Request("http://local/api/customs/ai-plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instructions: "keep machines", freight: 3000, lines: LINES }) }));
    expect(unsigned.status).toBe(401);

    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"]));
    const forbidden = await POST(new Request("http://local/api/customs/ai-plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instructions: "keep machines", freight: 3000, lines: LINES }) }));
    expect(forbidden.status).toBe(403);
  });

  it("uses the no-key fallback and never writes to the database", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CUSTOMS"]));
    const { POST } = await import("../src/app/api/customs/ai-plan/route");
    const response = await POST(new Request("http://local/api/customs/ai-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instructions: "Leave out furniture and boards, keep machines", fx: 130, freight: 3000, lines: LINES }),
    }));
    const body = await response.json() as { saved?: boolean; source?: string; notice?: string; included?: boolean[]; selected?: { total: number }; full?: { total: number }; decisions?: { keep: boolean }[] };
    expect(response.status).toBe(200);
    expect(body.saved).toBe(false);
    expect(body.source).toBe("no-key");
    expect(body.notice).toBe(AI_KEY_MISSING_NOTICE);
    expect(body.included).toEqual([true, false, false]);
    expect(body.selected?.total).toBeLessThan(body.full?.total || 0);
    expect(prismaWrite).not.toHaveBeenCalled();
    expect(rememberPreviousRows).not.toHaveBeenCalled();
    expect(rememberComparisons).not.toHaveBeenCalled();
    expect(saveCustomsJob).not.toHaveBeenCalled();
  });

  it("applies a mocked AI include list and ignores AI tax math", async () => {
    process.env.OPENAI_API_KEY = "test-openai-key";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ include: [0], decisions: [{ index: 0, keep: true, reason: "machine" }, { index: 1, keep: false, reason: "furniture" }, { index: 2, keep: false, reason: "boards" }], summary: "Load only the machine.", totalTax: 12 }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } })));
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"]));
    const { POST } = await import("../src/app/api/customs/ai-plan/route");
    const response = await POST(new Request("http://local/api/customs/ai-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instructions: "Keep only the machine", fx: 130, freight: 3000, lines: LINES }),
    }));
    const body = await response.json() as { source?: string; included?: boolean[]; selected?: { total: number }; summary?: string };
    expect(response.status).toBe(200);
    expect(body.source).toBe("ai");
    expect(body.included).toEqual([true, false, false]);
    expect(body.summary).toBe("Load only the machine.");
    expect(body.selected?.total).toBeGreaterThan(1000);
    expect(JSON.stringify(body)).not.toContain("test-openai-key");
  });

  it("falls back when the AI reply is invalid", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "sorry I cannot" } }] }), { status: 200 })));
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CUSTOMS"]));
    const { POST } = await import("../src/app/api/customs/ai-plan/route");
    const response = await POST(new Request("http://local/api/customs/ai-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instructions: "Acha fanicha, weka mashine", fx: 130, freight: 3000, lines: LINES }),
    }));
    const body = await response.json() as { source?: string; notice?: string; included?: boolean[] };
    expect(body.source).toBe("fallback");
    expect(body.notice).toMatch(/could not be read/);
    expect(body.included?.[1]).toBe(false);
  });

  it("uploads a packing list, calculates taxes, and writes nothing", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CUSTOMS"]));
    const { POST } = await import("../src/app/api/customs/packing-plan/route");
    const form = new FormData();
    form.set("file", await packingFile());
    form.set("fx", "130");
    form.set("freight", "3000");
    const response = await POST(new Request("http://local/api/customs/packing-plan", { method: "POST", body: form }));
    const body = await response.json() as { saved?: boolean; lines?: { desc: string; total: number; taxPerCbm: number | null }[]; full?: { total: number } };
    expect(response.status).toBe(200);
    expect(body.saved).toBe(false);
    expect(body.lines?.length).toBe(3);
    expect(body.lines?.[1].total).toBeGreaterThan(body.lines?.[0].total || 0);
    expect(body.full?.total).toBeGreaterThan(0);
    expect(prismaWrite).not.toHaveBeenCalled();
    expect(rememberPreviousRows).not.toHaveBeenCalled();
    expect(saveCustomsJob).not.toHaveBeenCalled();
  });

  it("keeps packing-plan uploads behind Customs Desk permission", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["DELIVERY"]));
    const { POST } = await import("../src/app/api/customs/packing-plan/route");
    const form = new FormData();
    form.set("file", await packingFile());
    form.set("freight", "3000");
    const response = await POST(new Request("http://local/api/customs/packing-plan", { method: "POST", body: form }));
    expect(response.status).toBe(403);
  });
});
