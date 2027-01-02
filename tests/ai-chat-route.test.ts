import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import {
  AI_CHAT_NO_KEY_NOTICE,
  AI_CHAT_NOT_FOUND_NOTICE,
  courtesyReply,
  limitReachedMessage,
  offTopicReply,
} from "../src/lib/ai-chat";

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

  it("refuses off-topic questions from D.O, Updates, Empty Return, Field Loading and Accounts before calling the AI provider", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const { getCurrentUser } = await import("../src/lib/session");
    const { POST } = await import("../src/app/api/ai-chat/route");
    const { answerChat } = await import("../src/server/ai-chat");
    const roles = [
      ["DELIVERY", "do-offtopic"],
      ["UPDATES", "updates-offtopic"],
      ["EMPTY", "empty-offtopic"],
      ["TRANSPORT_CLERK", "field-offtopic"],
      ["ACCOUNTANT", "accounts-offtopic"],
    ] as const;

    for (const [role, id] of roles) {
      const user = makePrincipal([role], { id, name: "Hassan Ali" });
      vi.mocked(getCurrentUser).mockResolvedValue(user);
      const response = await POST(new Request("http://local/api/ai-chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "Who won the football world cup?" }),
      }));
      const body = await response.json() as { reply?: string; source?: string };
      expect(response.status).toBe(200);
      expect(body.source).toBe("off-topic");
      expect(body.reply).toBe("Hey Hassan, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!");
      expect(body.reply).toBe(offTopicReply(user));

      const direct = await answerChat({ user, message: "Give me a recipe for chicken stew", fetchImpl });
      expect(direct).toMatchObject({ status: 200, calledProvider: false, source: "off-topic" });
      expect("reply" in direct && direct.reply).toBe(offTopicReply(user));
    }

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
    expect(usageUpsert).toHaveBeenCalled();
  });

  it("returns a clean live-ERP not-found reply for an unmatched BL without calling the AI provider", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    findMany.mockResolvedValue([]);
    const { getCurrentUser } = await import("../src/lib/session");
    const { answerChat } = await import("../src/server/ai-chat");
    const user = makePrincipal(["DELIVERY"], { id: "do-missing", name: "Hassan Ali" });
    vi.mocked(getCurrentUser).mockResolvedValue(user);
    const result = await answerChat({
      user,
      message: "Has MISSINGBL-999 been lodged?",
      fetchImpl,
    });
    expect(result).toMatchObject({
      status: 200,
      calledProvider: false,
      source: "not-found",
      reply: AI_CHAT_NOT_FOUND_NOTICE,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalled();
  });

  it("answers greetings and help questions locally without calling the AI provider", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const { answerChat } = await import("../src/server/ai-chat");
    const user = makePrincipal(["UPDATES"], { id: "updates-hello", name: "Peter Otieno" });
    const hello = await answerChat({ user, message: "Hello", fetchImpl });
    const help = await answerChat({ user, message: "What can I ask with my role?", fetchImpl });
    expect(hello).toMatchObject({ status: 200, calledProvider: false, source: "local", remaining: 30, used: 0 });
    expect("reply" in hello && hello.reply).toBe("Hey Peter! All good — which BL, container, or truck can I check for you?");
    expect(help).toMatchObject({ status: 200, calledProvider: false, source: "local" });
    expect("reply" in help && help.reply).toMatch(/CargoKing ERP/);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
    expect(usageUpsert).toHaveBeenCalledTimes(1);
  });

  it("answers pure greetings, thanks and farewells without xAI credits or daily quota use", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const { getCurrentUser } = await import("../src/lib/session");
    const { POST } = await import("../src/app/api/ai-chat/route");
    const { answerChat } = await import("../src/server/ai-chat");
    const user = makePrincipal(["DELIVERY"], { id: "do-hi", name: "Yusuf Ali" });
    vi.mocked(getCurrentUser).mockResolvedValue(user);

    const productionHi = await POST(new Request("http://local/api/ai-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Hi what's up" }),
    }));
    const productionBody = await productionHi.json() as { reply?: string; source?: string; remaining?: number; used?: number };
    expect(productionHi.status).toBe(200);
    expect(productionBody.source).toBe("local");
    expect(productionBody.reply).toBe("Hey Yusuf! All good — which BL, container, or truck can I check for you?");
    expect(productionBody.reply).not.toMatch(/Boss AYG|gossiping/);
    expect(productionBody.remaining).toBe(30);
    expect(productionBody.used).toBe(0);

    const samples = [
      "hi", "hello", "hey what's up", "good morning how are you", "habari", "mambo",
      "asalamu alaykum", "thanks", "asante", "ok", "bye", "kwaheri", "Hi what's up bro 👋",
    ];
    for (const message of samples) {
      const result = await answerChat({ user, message, fetchImpl });
      expect(result).toMatchObject({ status: 200, calledProvider: false, source: "local", remaining: 30, used: 0 });
      expect("reply" in result && result.reply).toBe(courtesyReply(user, message));
      expect("reply" in result && result.reply).not.toMatch(/Boss AYG|gossiping/);
    }

    const customs = await answerChat({
      user: makePrincipal(["CUSTOMS"], { id: "customs-hi", name: "Amina Customs" }),
      message: "Hi what's up",
      fetchImpl,
    });
    expect("reply" in customs && customs.reply).toBe("Hey Amina! All good — which BL, container, truck, or customs question can I help with?");

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
    expect(usageUpsert).not.toHaveBeenCalled();
  });

  it("still looks up work questions and still refuses greeting-plus-off-topic questions", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const { answerChat } = await import("../src/server/ai-chat");
    const user = makePrincipal(["DELIVERY"], { id: "do-mixed", name: "Hassan Ali" });

    const work = await answerChat({ user, message: "Hi, is BL DEMOBL-OPEN D.O lodged?", fetchImpl });
    expect(work).toMatchObject({ status: 200, calledProvider: false, source: "no-key" });
    expect("reply" in work && work.reply).toContain("DEMOBL-OPEN");
    expect("reply" in work && work.reply).not.toMatch(/All good/);
    expect(findMany).toHaveBeenCalled();

    findMany.mockClear();
    const carried = await answerChat({ user, message: "Good morning, who carried MSCU1234567?", fetchImpl });
    expect("reply" in carried && carried.reply).not.toBe(courtesyReply(user, "Good morning"));
    expect(findMany).toHaveBeenCalled();

    findMany.mockClear();
    const truck = await answerChat({ user, message: "Mambo, status of truck KDV 353D", fetchImpl });
    expect("reply" in truck && truck.reply).not.toMatch(/All good/);
    expect(findMany).toHaveBeenCalled();

    findMany.mockClear();
    process.env.XAI_API_KEY = "test-xai-key";
    for (const message of ["Hi, who won the Arsenal match?", "Hello tell me a joke", "Hey what's the weather in Nairobi?", "Who won the football world cup?"]) {
      const refused = await answerChat({ user, message, fetchImpl });
      expect(refused).toMatchObject({
        status: 200,
        calledProvider: false,
        source: "off-topic",
        reply: "Hey Hassan, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!",
      });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
    expect(usageUpsert).toHaveBeenCalled();
  });

  it("still answers a pure greeting after the daily limit is already used up", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    usageFind.mockResolvedValue({ count: 30 });
    const { answerChat } = await import("../src/server/ai-chat");
    const user = makePrincipal(["DELIVERY"], { id: "do-limit-hi", name: "Yusuf Ali" });
    const hello = await answerChat({ user, message: "Hi what's up", fetchImpl });
    expect(hello).toMatchObject({
      status: 200,
      calledProvider: false,
      source: "local",
      remaining: 0,
      used: 30,
      reply: "Hey Yusuf! All good — which BL, container, or truck can I check for you?",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(usageUpsert).not.toHaveBeenCalled();
  });

  it("lets Customs Desk and Admin ask a customs HS duty question with no BL and reach the AI provider", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    findMany.mockResolvedValue([]);
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: "HS 8703.23 CET duty depends on the EAC schedule." } }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchImpl);
    const { answerChat } = await import("../src/server/ai-chat");

    const customs = await answerChat({
      user: makePrincipal(["CUSTOMS"], { id: "customs-1", name: "Amina Customs" }),
      message: "What is the EAC CET duty rate for HS 8703.23?",
      fetchImpl,
    });
    expect(customs).toMatchObject({ status: 200, calledProvider: true, source: "ai" });
    expect("reply" in customs && customs.reply).toMatch(/HS 8703.23/);

    const admin = await answerChat({
      user: makePrincipal(["OWNER"], { id: "admin-1", name: "Office Admin" }),
      message: "How is ACD calculated for Kenya Customs, including IDF, RDL and VAT?",
      fetchImpl,
    });
    expect(admin).toMatchObject({ status: 200, calledProvider: true, source: "ai" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const customsPayload = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body || "{}")) as { messages?: { content: string }[] };
    expect(JSON.stringify(customsPayload)).toMatch(/HS code, EAC CET duty/);
    expect(JSON.stringify(customsPayload)).toContain("Hey Amina, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!");
  });

  it("still refuses blatant non-work trivia from Customs Desk before calling the AI provider", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const { answerChat } = await import("../src/server/ai-chat");
    const result = await answerChat({
      user: makePrincipal(["CUSTOMS"], { id: "customs-2", name: "Amina Customs" }),
      message: "Who won the football world cup?",
      fetchImpl,
    });
    expect(result).toMatchObject({
      status: 200,
      calledProvider: false,
      source: "off-topic",
      reply: "Hey Amina, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("looks up a BL even when a hyphenated word is stuck to the number", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    findMany.mockImplementation(async (args: { where?: unknown }) => {
      const where = JSON.stringify(args.where || {});
      if (where.includes("HUA607352500") && !where.includes("HUA607352500-WHAT")) {
        return [{ ...liveRow(), blNumber: "HUA607352500", consignee: { name: "Rongtai" } }];
      }
      return [];
    });
    const { answerChat } = await import("../src/server/ai-chat");
    const result = await answerChat({
      user: makePrincipal(["UPDATES"], { id: "updates-hua", name: "Peter Otieno" }),
      message: "HUA607352500-what about this one",
      fetchImpl,
    });
    expect(result).toMatchObject({ status: 200, calledProvider: false, source: "options" });
    expect("reply" in result && result.reply).toMatch(/Found BL HUA607352500/);
    expect("options" in result && result.options?.length).toBeGreaterThan(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("resolves Rongtai 133 shorthand and asks the user to pick when several BLs match", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const rongtai = (blNumber: string) => ({
      ...liveRow(),
      id: blNumber,
      blNumber,
      consignee: { name: "Rongtai Metals" },
      vessel: "DEMO VESSEL",
    });
    findMany.mockImplementation(async (args: { where?: unknown }) => {
      const where = JSON.stringify(args.where || {});
      if (where.includes("Rongtai") && where.includes("133")) return [rongtai("HUA607351133")];
      if (where.includes("Rongtai") && where.includes("351")) return [rongtai("COSU647503351"), rongtai("HUA607350351")];
      return [];
    });
    const { answerChat } = await import("../src/server/ai-chat");
    const user = makePrincipal(["DELIVERY"], { id: "do-rongtai", name: "Hassan Ali" });

    const single = await answerChat({ user, message: "Rongtai 133", fetchImpl });
    expect(single).toMatchObject({ status: 200, calledProvider: false, source: "options" });
    expect("reply" in single && single.reply).toMatch(/Found BL HUA607351133/);

    const many = await answerChat({ user, message: "what about Rongtai 351", fetchImpl });
    expect(many).toMatchObject({ status: 200, calledProvider: false, source: "choices" });
    expect("reply" in many && many.reply).toMatch(/Pick the exact BL/);
    expect("choices" in many && many.choices?.map((choice) => choice.value)).toEqual(["COSU647503351", "HUA607350351"]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns cached A/B/C/D answers for a broad BL query and still answers a specific question directly", async () => {
    process.env.XAI_API_KEY = "test-xai-key";
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: "DEMOBL-OPEN D.O is lodged." } }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchImpl);
    const { answerChat } = await import("../src/server/ai-chat");
    const user = makePrincipal(["DELIVERY"], { id: "do-broad", name: "Hassan Ali" });

    const broad = await answerChat({ user, message: "DEMOBL-OPEN What about this", fetchImpl });
    expect(broad).toMatchObject({ status: 200, calledProvider: false, source: "options" });
    expect("reply" in broad && broad.reply).toBe("Found BL DEMOBL-OPEN — please be specific, what do you need to know?");
    expect("options" in broad && broad.options?.map((option) => option.key)).toEqual(["A", "B", "C", "D"]);
    expect("options" in broad && broad.options?.every((option) => option.answer.includes("DEMOBL-OPEN"))).toBe(true);
    expect(JSON.stringify(broad)).not.toContain(String(SECRET));
    expect(fetchImpl).not.toHaveBeenCalled();

    const specific = await answerChat({ user, message: "Is BL DEMOBL-OPEN D.O lodged?", fetchImpl });
    expect(specific).toMatchObject({ status: 200, calledProvider: true, source: "ai" });
    expect("reply" in specific && specific.reply).toBe("DEMOBL-OPEN D.O is lodged.");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
