import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { AI_CHAT_NO_KEY_NOTICE, limitReachedMessage } from "../src/lib/ai-chat";

const findMany = vi.fn();
const settingFind = vi.fn();
const usageFind = vi.fn();
const usageUpsert = vi.fn();
const usageUpdate = vi.fn();
const executeRaw = vi.fn();
const writeMethods = {
  billUpdate: vi.fn(),
  paymentUpdate: vi.fn(),
  userUpdate: vi.fn(),
  fuelUpdate: vi.fn(),
};

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/client-access", () => ({ officeAccessWhere: vi.fn(async () => ({})) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $executeRawUnsafe: (...args: unknown[]) => executeRaw(...args),
    setting: { findUnique: (...args: unknown[]) => settingFind(...args), upsert: vi.fn() },
    aiChatUsage: {
      findUnique: (...args: unknown[]) => usageFind(...args),
      upsert: (...args: unknown[]) => usageUpsert(...args),
      update: (...args: unknown[]) => usageUpdate(...args),
    },
    billOfLading: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => writeMethods.billUpdate(...args),
      create: vi.fn(),
      delete: vi.fn(),
    },
    paymentRequest: { update: (...args: unknown[]) => writeMethods.paymentUpdate(...args), create: vi.fn(), delete: vi.fn() },
    user: { update: (...args: unknown[]) => writeMethods.userUpdate(...args) },
    fuelRecord: { update: (...args: unknown[]) => writeMethods.fuelUpdate(...args), create: vi.fn() },
  },
}));

const SECRET = 919191.91;

function liveRow() {
  return {
    id: "bl_open",
    blNumber: "DEMOBL-OPEN",
    officeClient: "KAISH",
    officeClientOther: null,
    cargoType: "CONTAINERISED",
    vessel: "DEMO VESSEL",
    voyage: "1",
    eta: new Date("2026-12-20T00:00:00.000Z"),
    arrivalDate: new Date("2026-12-21T00:00:00.000Z"),
    vesselArrivedAt: new Date("2026-12-21T08:00:00.000Z"),
    dischargeDate: new Date("2026-12-22T00:00:00.000Z"),
    dischargeStatus: "DISCHARGED",
    dischargedCount: 2,
    gateInDate: new Date("2026-12-23T00:00:00.000Z"),
    entryStatus: "REGISTERED",
    officeEntryNumber: "ENT-1001",
    entryStation: "FOCUS",
    clearanceStation: "FOCUS",
    clearanceStationOther: null,
    customsValue: SECRET,
    consignee: { name: "DEMO Coastline Mills" },
    containers: [
      { number: "DMOU7000001", size: "40FT", dischargeDate: new Date("2026-12-22T00:00:00.000Z"), gatedInDate: new Date("2026-12-23T00:00:00.000Z"), emptyReturn: null },
    ],
    doRecord: { paid: true, lodged: true, issued: false, telexConfirmed: true, doExpiry: null, guaranteeExpiry: null },
    payments: [{ kind: "DO", chargeType: "SHIPPING", amount: SECRET, currency: "USD", status: "APPROVED", paidAmount: SECRET }],
    accounting: { portCfs: SECRET, shippingAmount: SECRET, shippingCurrency: "USD", kraFacilitation: 1, operations: 1, transportation: 1, extraTransport: 0, entryNumber: "ENT-1001" },
    fieldLoadings: [],
    trips: [],
  };
}

describe("AI Assistant API", () => {
  beforeEach(() => {
    findMany.mockReset();
    settingFind.mockReset();
    usageFind.mockReset();
    usageUpsert.mockReset();
    usageUpdate.mockReset();
    executeRaw.mockReset();
    writeMethods.billUpdate.mockReset();
    writeMethods.paymentUpdate.mockReset();
    writeMethods.userUpdate.mockReset();
    writeMethods.fuelUpdate.mockReset();
    settingFind.mockResolvedValue(null);
    usageFind.mockResolvedValue({ count: 0 });
    usageUpsert.mockResolvedValue({ count: 1 });
    executeRaw.mockResolvedValue(0);
    findMany.mockResolvedValue([liveRow()]);
    delete process.env.OPENAI_API_KEY;
    delete process.env.XAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.AI_CHAT_DAILY_LIMIT;
    vi.unstubAllGlobals();
  });

  it("rejects unsigned users", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const { POST } = await import("../src/app/api/ai-chat/route");
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    const response = await POST(new Request("http://local/api/ai-chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "Hello" }) }));
    expect(response.status).toBe(401);
  });

  it("looks up a live BL without writing ERP records and hides money from Updates", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"], { id: "updates-1", name: "Peter Otieno" }));
    const { POST } = await import("../src/app/api/ai-chat/route");
    const response = await POST(new Request("http://local/api/ai-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Has DEMOBL-OPEN started discharging?" }),
    }));
    const body = await response.json() as { reply?: string; source?: string; remaining?: number; limit?: number };
    expect(response.status).toBe(200);
    expect(body.source).toBe("no-key");
    expect(body.reply).toContain(AI_CHAT_NO_KEY_NOTICE);
    expect(body.reply).toContain("DEMOBL-OPEN");
    expect(body.reply).toMatch(/DISCHARGED|discharge/i);
    expect(body.reply).not.toContain(String(SECRET));
    expect(body.remaining).toBe(29);
    expect(body.limit).toBe(30);
    expect(findMany).toHaveBeenCalled();
    expect(writeMethods.billUpdate).not.toHaveBeenCalled();
    expect(writeMethods.paymentUpdate).not.toHaveBeenCalled();
    expect(writeMethods.userUpdate).not.toHaveBeenCalled();
    expect(writeMethods.fuelUpdate).not.toHaveBeenCalled();
    const include = findMany.mock.calls[0]?.[0]?.include as { payments?: unknown; accounting?: unknown };
    expect(include.payments).toBeUndefined();
    expect(include.accounting).toBeUndefined();
  });

  it("lets D.O staff see lodging status from the live record", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["DELIVERY"], { id: "do-1", name: "Hassan Ali" }));
    const { POST } = await import("../src/app/api/ai-chat/route");
    const response = await POST(new Request("http://local/api/ai-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Has the D.O for DEMOBL-OPEN been lodged?" }),
    }));
    const body = await response.json() as { reply?: string };
    expect(body.reply).toMatch(/lodged/i);
    expect(body.reply).toContain("DEMOBL-OPEN");
    const include = findMany.mock.calls[0]?.[0]?.include as { payments?: unknown };
    expect(include.payments).toBeTruthy();
  });

  it("returns the daily-limit message without calling the AI provider", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    usageFind.mockResolvedValue({ count: 30 });
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["DELIVERY"], { id: "do-1", name: "Hassan Ali" }));
    const { POST } = await import("../src/app/api/ai-chat/route");
    const response = await POST(new Request("http://local/api/ai-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Has DEMOBL-OPEN been lodged?" }),
    }));
    const body = await response.json() as { reply?: string; limited?: boolean; remaining?: number; source?: string };
    expect(response.status).toBe(200);
    expect(body.limited).toBe(true);
    expect(body.source).toBe("limit");
    expect(body.remaining).toBe(0);
    expect(body.reply).toBe(limitReachedMessage(30));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(usageUpsert).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("sends only role-scoped live facts to the model", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body || "{}")) as { messages?: { content: string }[] };
      const joined = JSON.stringify(payload);
      expect(joined).toContain("DEMOBL-OPEN");
      expect(joined).not.toContain(String(SECRET));
      expect(joined).not.toContain("test-xai-key");
      return new Response(JSON.stringify({ choices: [{ message: { content: "DEMOBL-OPEN is discharged." } }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchImpl);
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"], { id: "updates-1", name: "Peter Otieno" }));
    const { POST } = await import("../src/app/api/ai-chat/route");
    const response = await POST(new Request("http://local/api/ai-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Discharge status of DEMOBL-OPEN?" }),
    }));
    const body = await response.json() as { reply?: string; source?: string };
    expect(body.source).toBe("ai");
    expect(body.reply).toBe("DEMOBL-OPEN is discharged.");
    expect(fetchImpl).toHaveBeenCalled();
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("api.x.ai");
  });
});
