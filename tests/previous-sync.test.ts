import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";

const previous: Record<string, unknown>[] = [];
const comparisons: { contentKey: string; reference: string; acdFobUsd: number }[] = [];

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn(async () => null) }));
vi.mock("@/server/price-check", () => ({ adviseComparison: vi.fn(async () => undefined) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    auditLog: { create: vi.fn(async ({ data }: { data: { summary: string; userId: string | null } }) => data) },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    previousValue: {
      findMany: vi.fn(async () => previous.map((row) => ({ ...row }))),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
        const index = previous.findIndex((row) => row.rowId === create.rowId);
        if (index >= 0) previous[index] = { ...previous[index], ...create };
        else previous.push(create);
        return create;
      }),
    },
    acdComparison: {
      findUnique: vi.fn(async ({ where }: { where: { contentKey: string } }) => comparisons.find((row) => row.contentKey === where.contentKey) || null),
      create: vi.fn(async ({ data }: { data: { contentKey: string; reference: string; acdFobUsd: number } }) => {
        comparisons.push({ contentKey: data.contentKey, reference: data.reference, acdFobUsd: data.acdFobUsd });
        return data;
      }),
    },
  },
}));

const KEY = "sync-key-for-tests-01";

const dutyRow = {
  rowId: "SYNC-PV-1",
  kind: "ACD",
  description: "POLYESTER FIBER",
  hsCode: "55032000",
  reference: "SENSIKI-1X40",
  fobUsd: 100,
  grossKg: 50,
  importDutyPct: 0,
};

const comparison = {
  consignee: "SENSIKI",
  reference: "SENSIKI 1X40FT",
  lines: [{ description: "PUMP", hsCode: "84137000", grossKg: 800, originalFobUsd: 2000, acdFobUsd: 1200 }],
};

function jsonRequest(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "local", ...headers },
    body: JSON.stringify(body),
  });
}

describe("previous values sync key", () => {
  beforeEach(() => {
    previous.length = 0;
    comparisons.length = 0;
    process.env.PREVIOUS_VALUES_SYNC_KEY = KEY;
  });

  afterEach(() => {
    delete process.env.PREVIOUS_VALUES_SYNC_KEY;
  });

  it("accepts X-Sync-Key and Bearer on both import routes, and rejects a bad or missing key", async () => {
    const { POST: importRows } = await import("../src/app/api/customs/previous-values/import/route");
    const { POST: importComparisons } = await import("../src/app/api/customs/previous-values/comparisons/import/route");

    const missing = await importRows(jsonRequest("/api/customs/previous-values/import", { rows: [dutyRow] }));
    expect(missing.status).toBe(401);

    const bad = await importComparisons(jsonRequest("/api/customs/previous-values/comparisons/import", { comparisons: [comparison] }, { "x-sync-key": "wrong-key-value-000" }));
    expect(bad.status).toBe(401);

    const header = await importRows(jsonRequest("/api/customs/previous-values/import", { rows: [dutyRow] }, { "x-sync-key": KEY }));
    expect(header.status).toBe(200);
    expect(await header.json()).toMatchObject({ ok: true, count: 1, importedBy: "Automated Sync" });

    const bearer = await importComparisons(jsonRequest("/api/customs/previous-values/comparisons/import", { comparisons: [comparison] }, { authorization: `Bearer ${KEY}` }));
    expect(bearer.status).toBe(200);
    expect(await bearer.json()).toMatchObject({ ok: true, saved: 1, importedBy: "Automated Sync" });
  });

  it("rejects any sync header when the configured key is missing or shorter than 16 characters", async () => {
    const { POST } = await import("../src/app/api/customs/previous-values/import/route");
    process.env.PREVIOUS_VALUES_SYNC_KEY = "";
    const empty = await POST(jsonRequest("/api/customs/previous-values/import", { rows: [dutyRow] }, { "x-sync-key": KEY }));
    expect(empty.status).toBe(401);

    delete process.env.PREVIOUS_VALUES_SYNC_KEY;
    const unset = await POST(jsonRequest("/api/customs/previous-values/import", { rows: [dutyRow] }, { authorization: `Bearer ${KEY}` }));
    expect(unset.status).toBe(401);

    process.env.PREVIOUS_VALUES_SYNC_KEY = "short-key";
    const short = await POST(jsonRequest("/api/customs/previous-values/import", { rows: [dutyRow] }, { "x-sync-key": "short-key" }));
    expect(short.status).toBe(401);
  });

  it("does not overwrite a stored row or shipment on a repeat sync", async () => {
    const { POST: importRows } = await import("../src/app/api/customs/previous-values/import/route");
    const { POST: importComparisons } = await import("../src/app/api/customs/previous-values/comparisons/import/route");
    const headers = { "x-sync-key": KEY };

    await importRows(jsonRequest("/api/customs/previous-values/import", { rows: [dutyRow] }, headers));
    const again = await importRows(jsonRequest("/api/customs/previous-values/import", { rows: [{ ...dutyRow, fobUsd: 999, description: "POLYESTER FIBER" }] }, headers));
    expect(await again.json()).toMatchObject({ count: 0, skippedDuplicate: 1 });
    expect(previous).toHaveLength(1);
    expect(previous[0].fobUsd).toBe(100);

    await importComparisons(jsonRequest("/api/customs/previous-values/comparisons/import", { comparisons: [comparison] }, headers));
    const repeat = await importComparisons(jsonRequest("/api/customs/previous-values/comparisons/import", { comparisons: [{ ...comparison, lines: [{ ...comparison.lines[0], acdFobUsd: 100 }] }] }, headers));
    expect(await repeat.json()).toMatchObject({ saved: 0, skippedDuplicate: 1 });
    expect(comparisons).toHaveLength(1);
    expect(comparisons[0].acdFobUsd).toBe(1200);
  });

  it("still lets an admin session import, and refuses a cross-site browser post", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const { POST } = await import("../src/app/api/customs/previous-values/import/route");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"]));
    const ok = await POST(jsonRequest("/api/customs/previous-values/import", { rows: [{ ...dutyRow, rowId: "ADMIN-1" }] }, { origin: "http://local" }));
    expect(ok.status).toBe(200);

    const cross = await POST(jsonRequest("/api/customs/previous-values/import", { rows: [{ ...dutyRow, rowId: "ADMIN-2" }] }, { origin: "https://evil.example" }));
    expect(cross.status).toBe(403);
    vi.mocked(getCurrentUser).mockResolvedValue(null);
  });
});
