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
    const body = await response.json() as { saved?: boolean; source?: string; notice?: string; totals?: { ctns: number; cbm: number; kg: number }; lines?: { desc: string }[]; highlights?: { biggestCbm?: { desc: string } }; shouldPreview?: boolean };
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
      body: JSON.stringify({ message: "why is CBM 58.34?", lines: preview.lines, sheets: preview.sheets, file: preview.file, history: [] }),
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
