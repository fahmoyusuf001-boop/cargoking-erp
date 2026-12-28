import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { REGROUP_KEY_MISSING_NOTICE } from "../src/lib/duty/packing-regroup";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: new Proxy({}, { get: () => vi.fn() }),
}));

const FIXTURE = path.join(__dirname, "fixtures", "ayg-loose-messy.xlsx");

async function packingFile() {
  const bytes = readFileSync(FIXTURE);
  return new File([bytes], "ayg-loose-messy.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

describe("packing regroup API", () => {
  beforeEach(() => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.XAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    vi.unstubAllGlobals();
  });

  it("rejects unsigned and non-customs users", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const { POST } = await import("../src/app/api/customs/packing-regroup/route");
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    const unsigned = await POST(new Request("http://local/api/customs/packing-regroup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sheets: [] }) }));
    expect(unsigned.status).toBe(401);

    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"]));
    const forbidden = await POST(new Request("http://local/api/customs/packing-regroup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sheets: [{ name: "x", rows: [] }] }) }));
    expect(forbidden.status).toBe(403);
  });

  it("regroups the uploaded AYG workbook without writing to the database", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CUSTOMS"]));
    const { POST } = await import("../src/app/api/customs/packing-regroup/route");
    const form = new FormData();
    form.set("file", await packingFile());
    const response = await POST(new Request("http://local/api/customs/packing-regroup", { method: "POST", body: form }));
    const body = await response.json() as { saved?: boolean; source?: string; notice?: string; totals?: { ctns: number; cbm: number; kg: number }; lines?: { desc: string; scannerSensitive?: boolean; valueNote?: string }[]; highlights?: { biggestCbm?: { desc: string } }; shouldPreview?: boolean; canProceed?: boolean; consolidationNote?: string };
    expect(response.status).toBe(200);
    expect(body.saved).toBe(false);
    expect(body.source).toBe("no-key");
    expect(body.notice).toBe(REGROUP_KEY_MISSING_NOTICE);
    expect(body.shouldPreview).toBe(true);
    expect(body.lines).toHaveLength(4);
    expect(body.totals?.ctns).toBe(440);
    expect(body.totals?.kg).toBe(18667);
    expect(body.totals?.cbm).toBeCloseTo(58.337, 3);
    expect(body.highlights?.biggestCbm?.desc).toMatch(/Filling machine/);
    expect(body.canProceed).toBe(true);
    expect(body.consolidationNote).toMatch(/max 20/);
    expect(body.lines?.some((line: { scannerSensitive?: boolean; desc: string }) => line.scannerSensitive && /Filling machine/i.test(line.desc))).toBe(true);
    expect(body.lines?.some((line: { valueNote?: string }) => /please take note/i.test(line.valueNote || ""))).toBe(true);
  });

  it("runs the discuss-first loop and returns an updated list", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"]));
    const { POST: regroup } = await import("../src/app/api/customs/packing-regroup/route");
    const form = new FormData();
    form.set("file", await packingFile());
    const preview = await (await regroup(new Request("http://local/api/customs/packing-regroup", { method: "POST", body: form }))).json() as { lines: unknown[]; sheets: unknown[]; file: string };

    const { POST: discuss } = await import("../src/app/api/customs/packing-regroup/discuss/route");
    const asked = await discuss(new Request("http://local/api/customs/packing-regroup/discuss", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "why is CBM 58.34?", lines: preview.lines, originalLines: preview.lines, sheets: preview.sheets, file: preview.file, history: [] }),
    }));
    const explained = await asked.json() as { reply?: string; changed?: boolean; totals?: { cbm: number } };
    expect(asked.status).toBe(200);
    expect(explained.changed).toBe(false);
    expect(explained.reply).toMatch(/Filling machine/);

    const changed = await discuss(new Request("http://local/api/customs/packing-regroup/discuss", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "split Filling machine into fuel dispensers HS 8413.11",
        lines: preview.lines,
        sheets: preview.sheets,
        file: preview.file,
        history: [{ role: "user", text: "why is CBM 58.34?" }, { role: "assistant", text: explained.reply }],
      }),
    }));
    const refined = await changed.json() as { changed?: boolean; lines?: { desc: string; hs: string }[]; totals?: { ctns: number; kg: number } };
    expect(refined.changed).toBe(true);
    expect(refined.lines?.[2].desc).toMatch(/Fuel dispensers/i);
    expect(refined.totals?.ctns).toBe(440);
    expect(refined.totals?.kg).toBe(18667);
  });

  it("renames the first AYG line through the discuss API without dropping cargo", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"]));
    const { POST: regroup } = await import("../src/app/api/customs/packing-regroup/route");
    const form = new FormData();
    form.set("file", await packingFile());
    const preview = await (await regroup(new Request("http://local/api/customs/packing-regroup", { method: "POST", body: form }))).json() as { lines: { desc: string; ctns: number; cbm: number; kg: number }[]; originalLines?: unknown[]; sheets: unknown[]; file: string; previousValues?: unknown[] };

    const { POST: discuss } = await import("../src/app/api/customs/packing-regroup/discuss/route");
    const response = await discuss(new Request("http://local/api/customs/packing-regroup/discuss", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "how about we call the first item REBAR CUTTING AND BENDING MACHINE & ACCESSORIES",
        lines: preview.lines,
        originalLines: preview.originalLines || preview.lines,
        previousValues: preview.previousValues || [],
        sheets: preview.sheets,
        file: preview.file,
        history: [],
      }),
    }));
    const body = await response.json() as { reply?: string; changed?: boolean; lines?: { desc: string; ctns: number; cbm: number; kg: number }[]; totals?: { ctns: number; cbm: number; kg: number } };
    expect(response.status).toBe(200);
    expect(body.changed).toBe(true);
    expect(body.reply).not.toMatch(/customs scanner/i);
    expect(body.reply).not.toMatch(/Past ACD|Market value note/i);
    expect(body.lines).toHaveLength(4);
    expect(body.lines?.[0].desc).toBe("REBAR CUTTING AND BENDING MACHINE & ACCESSORIES");
    expect(body.lines?.[0].ctns).toBe(4);
    expect(body.lines?.[0].kg).toBe(1050);
    expect(body.totals?.ctns).toBe(440);
    expect(body.totals?.kg).toBe(18667);
  });

  it("pushes back on the discuss API before a scanner-sensitive removal", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CUSTOMS"]));
    const { POST } = await import("../src/app/api/customs/packing-regroup/discuss/route");
    const response = await POST(new Request("http://local/api/customs/packing-regroup/discuss", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "remove the filling machine",
        lines: [
          { desc: "Filling machine", hs: "84131100", ctns: 35, cbm: 35.36, kg: 8617, fob: 0, members: ["Filling machine"] },
          { desc: "Cutting wheels", hs: "68042200", ctns: 400, cbm: 8.112, kg: 8000, fob: 0, members: ["Cutting wheels"] },
        ],
      }),
    }));
    const body = await response.json() as { reply?: string; changed?: boolean; lines?: { desc: string }[] };
    expect(response.status).toBe(200);
    expect(body.changed).toBe(false);
    expect(body.lines).toHaveLength(2);
    expect(body.reply).toMatch(/customs scanner/);
    expect(body.reply).not.toMatch(/Past ACD/i);
    expect(body.reply).not.toMatch(/Market value note/i);
  });

  it("keeps discuss behind Customs Desk permission", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["DELIVERY"]));
    const { POST } = await import("../src/app/api/customs/packing-regroup/discuss/route");
    const response = await POST(new Request("http://local/api/customs/packing-regroup/discuss", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "why?", lines: [{ desc: "x", ctns: 1, cbm: 1, kg: 1 }] }),
    }));
    expect(response.status).toBe(403);
  });
});
