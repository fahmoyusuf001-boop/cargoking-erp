import { readFileSync } from "fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FORM_SAVING_LABEL, FORM_TOKEN_FIELD, isReplayableStatus, normalizeFormToken, payloadDedupeKey } from "../src/lib/form-submit";

type Row = {
  id: string;
  dedupeKey: string;
  token: string | null;
  userKey: string;
  payloadHash: string;
  status: string;
  httpStatus: number | null;
  location: string | null;
  contentType: string | null;
  bodyText: string | null;
  setCookie: string | null;
  createdAt: Date;
  finishedAt: Date | null;
};

const rows = new Map<string, Row>();

vi.mock("@/lib/session", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "user-ali" })),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    formSubmitGuard: {
      findUnique: vi.fn(async ({ where }: { where: { dedupeKey: string } }) => rows.get(where.dedupeKey) || null),
      findFirst: vi.fn(async ({ where }: { where: { userKey: string; payloadHash: string; status: string; createdAt: { gte: Date } } }) => {
        return [...rows.values()]
          .filter((row) => row.userKey === where.userKey && row.payloadHash === where.payloadHash && row.status === where.status && row.createdAt >= where.createdAt.gte)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] || null;
      }),
      create: vi.fn(async ({ data }: { data: Partial<Row> & { dedupeKey: string; userKey: string; payloadHash: string } }) => {
        if (rows.has(data.dedupeKey)) throw new Error("unique");
        const row: Row = {
          id: `g${rows.size + 1}`,
          dedupeKey: data.dedupeKey,
          token: data.token || null,
          userKey: data.userKey,
          payloadHash: data.payloadHash,
          status: data.status || "PENDING",
          httpStatus: null,
          location: null,
          contentType: null,
          bodyText: null,
          setCookie: null,
          createdAt: new Date(),
          finishedAt: null,
        };
        rows.set(row.dedupeKey, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        const row = [...rows.values()].find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { dedupeKey: string }; data: Partial<Row> }) => {
        const row = rows.get(where.dedupeKey);
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      }),
      upsert: vi.fn(async ({ where, create, update }: { where: { dedupeKey: string }; create: Partial<Row> & { dedupeKey: string; userKey: string; payloadHash: string }; update: Partial<Row> }) => {
        const existing = rows.get(where.dedupeKey);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row: Row = {
          id: `g${rows.size + 1}`,
          token: create.token || null,
          status: create.status || "PENDING",
          httpStatus: create.httpStatus ?? null,
          location: create.location ?? null,
          contentType: create.contentType ?? null,
          bodyText: create.bodyText ?? null,
          setCookie: create.setCookie ?? null,
          createdAt: new Date(),
          finishedAt: create.finishedAt ?? null,
          ...create,
        };
        rows.set(row.dedupeKey, row);
        return row;
      }),
      deleteMany: vi.fn(async ({ where }: { where: { dedupeKey?: string; status?: { in: string[] }; createdAt?: { lt: Date } } }) => {
        let count = 0;
        for (const [key, row] of rows) {
          if (where.dedupeKey && row.dedupeKey !== where.dedupeKey) continue;
          if (where.status?.in && !where.status.in.includes(row.status)) continue;
          if (where.createdAt?.lt && !(row.createdAt < where.createdAt.lt)) continue;
          rows.delete(key);
          count += 1;
        }
        return { count };
      }),
    },
  },
}));

import { guardFormPost } from "../src/server/form-submit-guard";

function saleRequest(token = "") {
  const body = new URLSearchParams({ action: "issue", kind: "SALE", partId: "brk", qty: "1", plate: "KDT071R" });
  if (token) body.set(FORM_TOKEN_FIELD, token);
  return new Request("http://local/api/spares", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
}

describe("form submit guard", () => {
  beforeEach(() => {
    rows.clear();
  });

  it("uses Saving… and a one-time token", () => {
    expect(FORM_SAVING_LABEL).toBe("Saving…");
    expect(normalizeFormToken("abc-123")).toBe("abc-123");
    expect(normalizeFormToken("bad token")).toBe("");
    expect(isReplayableStatus(303)).toBe(true);
    expect(isReplayableStatus(400)).toBe(false);
    expect(payloadDedupeKey("u1", "hash", 10_000)).toContain("payload:u1:hash:");
  });

  it("returns the first SALE result when the same form is posted twice", async () => {
    let writes = 0;
    const run = async () => {
      writes += 1;
      return new Response(null, { status: 303, headers: { Location: "/spares/issue?ok=Request%20sent%20for%20approval" } });
    };
    const first = await guardFormPost(saleRequest("sale-token-1"), run);
    const second = await guardFormPost(saleRequest("sale-token-1"), run);
    expect(writes).toBe(1);
    expect(first.status).toBe(303);
    expect(second.status).toBe(303);
    expect(second.headers.get("Location")).toBe("/spares/issue?ok=Request%20sent%20for%20approval");
  });

  it("dedupes the same user and payload within 10 seconds even without a token", async () => {
    let writes = 0;
    const run = async () => {
      writes += 1;
      return new Response(null, { status: 303, headers: { Location: "/spares/issue?ok=1" } });
    };
    await guardFormPost(saleRequest(), run);
    await guardFormPost(saleRequest(), run);
    expect(writes).toBe(1);
  });

  it("lets a failed submit be tried again", async () => {
    let writes = 0;
    const bad = async () => {
      writes += 1;
      return new Response(null, { status: 303, headers: { Location: "/spares/issue?error=Choose%20a%20part" } });
    };
    expect((await guardFormPost(saleRequest("retry-1"), bad)).headers.get("Location")).toContain("error=");
    expect((await guardFormPost(saleRequest("retry-1"), bad)).headers.get("Location")).toContain("error=");
    expect(writes).toBe(2);
  });

  it("is wired into the root layout and the spares Issue/Sale route", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("SubmitGuard");
    expect(readFileSync("src/components/submit-guard.tsx", "utf8")).toContain("FORM_SAVING_LABEL");
    expect(readFileSync("src/app/api/spares/route.ts", "utf8")).toContain("guardFormPost");
    expect(readFileSync("src/app/api/spares/jobs/route.ts", "utf8")).toContain("guardFormPost");
    expect(readFileSync("src/app/api/inspection/route.ts", "utf8")).toContain("guardFormPost");
  });
});
