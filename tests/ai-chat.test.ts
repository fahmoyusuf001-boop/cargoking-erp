import { describe, expect, it } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import {
  AI_CHAT_NO_KEY_NOTICE,
  AI_CHAT_NOT_FOUND_NOTICE,
  canAskBroaderCustomsWork,
  chatScope,
  classifyAssistantQuestion,
  courtesyKind,
  courtesyReply,
  dailyLimitFrom,
  extractLookupTokens,
  factsContainMoney,
  greetingFor,
  helpReply,
  isBroadShipmentQuery,
  isGreetingMessage,
  isHelpMessage,
  parseShipmentShorthand,
  shipmentAspectOptions,
  limitReachedMessage,
  nairobiDayKey,
  nextNairobiMidnightIso,
  offTopicReply,
  projectShipmentFacts,
  remainingMessages,
  starterQuestions,
  stripUnauthorizedFacts,
  fallbackAnswer,
  systemPrompt,
  type LiveShipmentRecord,
} from "../src/lib/ai-chat";
import { officeLinks } from "../src/lib/permissions";

const SECRET_AMOUNT = 424242.42;

function secretFile(): LiveShipmentRecord {
  return {
    id: "bl_secret",
    blNumber: "DEMOBL-OPEN",
    officeClient: "KAISH",
    cargoType: "CONTAINERISED",
    vessel: "DEMO VESSEL",
    voyage: "12",
    eta: "2026-12-20",
    arrivalDate: "2026-12-21",
    vesselArrivedAt: "2026-12-21T08:00:00.000Z",
    dischargeDate: "2026-12-22",
    dischargeStatus: "DISCHARGED",
    dischargedCount: 2,
    gateInDate: "2026-12-23",
    entryStatus: "REGISTERED",
    officeEntryNumber: "ENT-1001",
    entryStation: "FOCUS",
    clearanceStation: "FOCUS",
    customsValue: SECRET_AMOUNT,
    consignee: { name: "DEMO Coastline Mills" },
    containers: [
      { number: "DMOU7000001", size: "40FT", dischargeDate: "2026-12-22", gatedInDate: "2026-12-23", emptyReturn: { dateReturned: null, depot: "", confirmedBy: "", dropConfirmed: false } },
      { number: "DMOU7000002", size: "20FT", dischargeDate: "2026-12-22", gatedInDate: "2026-12-23", emptyReturn: null },
    ],
    doRecord: { paid: true, lodged: true, issued: false, telexConfirmed: true, doExpiry: "2026-12-30", guaranteeExpiry: "2026-12-29" },
    payments: [{ kind: "DO", chargeType: "SHIPPING", amount: SECRET_AMOUNT, currency: "USD", status: "APPROVED", paidAmount: SECRET_AMOUNT }],
    accounting: { portCfs: SECRET_AMOUNT, shippingAmount: SECRET_AMOUNT, shippingCurrency: "USD", kraFacilitation: 1500, operations: 800, transportation: 45000, extraTransport: 0, entryNumber: "ENT-1001" },
    fieldLoadings: [{
      loadedOn: "2026-12-24",
      trucks: "KAA123A",
      gateOutAt: null,
      gatePass: { reference: "CGP-20261224-001", location: "Mombasa" },
      lines: [{ containerNumber: "DMOU7000001", plate: "KAA123A", gateOutAt: null }],
    }],
    trips: [{ status: "PLANNED", truck: { registration: "KAA123A" } }],
  };
}

function emptyReturnFile(): LiveShipmentRecord {
  return {
    id: "bl_empty",
    blNumber: "DEMOBL-BACK",
    officeClient: "SMART",
    cargoType: "CONTAINERISED",
    consignee: { name: "DEMO Northline Commodities" },
    customsValue: SECRET_AMOUNT,
    containers: [
      {
        number: "PCIU8988001",
        size: "40FT",
        emptyReturn: { dateReturned: null, depot: "", confirmedBy: "", dropConfirmed: false },
      },
      {
        number: "DMOU9000001",
        size: "40FT",
        emptyReturn: { dateReturned: "2026-12-26", depot: "DEMO Mombasa Depot", confirmedBy: "Grace Mwangi", dropConfirmed: true },
      },
    ],
    payments: [{ kind: "DO", chargeType: "SHIPPING", amount: SECRET_AMOUNT, currency: "USD", status: "APPROVED", paidAmount: SECRET_AMOUNT }],
    accounting: { portCfs: SECRET_AMOUNT, shippingAmount: SECRET_AMOUNT, shippingCurrency: "USD", kraFacilitation: 1500, operations: 800, transportation: 45000, extraTransport: 0, entryNumber: "ENT-1001" },
    fieldLoadings: [{
      loadedOn: "2026-12-16",
      trucks: "KDT071R",
      transportCompany: "DEMO Hauliers",
      gateOutAt: "2026-12-17T08:00:00.000Z",
      gatePass: { reference: "CGP-20261217-001", location: "Mombasa" },
      lines: [
        { containerNumber: "PCIU8988001", plate: "KDT071R", ownerName: "DEMO Hauliers", gateOutAt: "2026-12-17T08:00:00.000Z" },
        { containerNumber: "DMOU9000001", plate: "KDT071R", ownerName: "DEMO Hauliers", gateOutAt: "2026-12-17T08:00:00.000Z" },
      ],
    }],
    trips: [{
      status: "DELIVERED",
      destinationName: "NAIROBI",
      outsideTransporter: "",
      container: { number: "PCIU8988001" },
      driver: { name: "DEMO Driver", phone: "0700000001" },
      truck: { registration: "KDT071R", transporterName: "DEMO Hauliers", ownerName: "DEMO Owner", driver: { name: "DEMO Driver", phone: "0700000001" } },
    }],
  };
}

describe("AI Assistant role scoping", () => {
  it("greets the signed-in person by first name and lists allowed modules", () => {
    const user = makePrincipal(["DELIVERY"], { name: "Hassan Ali (DEMO Delivery)" });
    expect(greetingFor(user)).toContain("Hello Hassan");
    expect(greetingFor(user)).toContain("Delivery Order");
    expect(greetingFor(user)).not.toContain("Accounting");
  });

  it("gives D.O, Updates and Field Loading staff different starter questions", () => {
    expect(starterQuestions(makePrincipal(["DELIVERY"])).join(" ")).toMatch(/D\.O/);
    expect(starterQuestions(makePrincipal(["UPDATES"])).join(" ")).toMatch(/discharg/i);
    expect(starterQuestions(makePrincipal(["TRANSPORT_CLERK"])).join(" ")).toMatch(/Field Loading|truck/i);
  });

  it("lets Updates see discharge facts and never money", () => {
    const user = makePrincipal(["UPDATES"], { name: "Peter Otieno" });
    const facts = stripUnauthorizedFacts(user, projectShipmentFacts(user, secretFile()));
    expect(facts.vessel).toBe("DEMO VESSEL");
    expect(facts.eta).toBe("2026-12-20");
    expect(facts.dischargeStatus).toMatch(/DISCHARGED/);
    expect(facts.containerCount).toBe(2);
    expect(facts.entryRegistered).toBe(true);
    expect(facts.station).toBe("FOCUS");
    expect(facts.payments).toBeUndefined();
    expect(facts.statement).toBeUndefined();
    expect(facts.customsValue).toBeUndefined();
    expect(facts.doLodged).toBeUndefined();
    expect(JSON.stringify(facts)).not.toContain(String(SECRET_AMOUNT));
    expect(factsContainMoney(facts)).toBe(false);
    expect(chatScope(user).deliveryMoney).toBe(false);
    expect(chatScope(user).accountsMoney).toBe(false);
  });

  it("lets D.O staff see lodging, issue, entry and station, including shipping amounts", () => {
    const user = makePrincipal(["DELIVERY"], { name: "Hassan Ali" });
    const facts = stripUnauthorizedFacts(user, projectShipmentFacts(user, secretFile()));
    expect(facts.doLodged).toBe(true);
    expect(facts.doIssued).toBe(false);
    expect(facts.doStatus).toMatch(/Lodged/);
    expect(facts.entryRegistered).toBe(true);
    expect(facts.station).toBe("FOCUS");
    expect(facts.payments).toBeTruthy();
    expect(facts.statement).toBeUndefined();
    expect(facts.customsValue).toBeUndefined();
    expect(JSON.stringify(facts)).toContain("424,242.42");
  });

  it("lets Field Loading staff see trucks and loading status without money or accounts figures", () => {
    const user = makePrincipal(["TRANSPORT_CLERK"], { name: "Field Clerk" });
    const facts = stripUnauthorizedFacts(user, projectShipmentFacts(user, secretFile()));
    expect(facts.loadingStatus).toBeTruthy();
    expect(facts.assignedTrucks).toEqual(["KAA123A"]);
    expect(facts.gatePass).toEqual(["CGP-20261224-001"]);
    expect(facts.payments).toBeUndefined();
    expect(facts.statement).toBeUndefined();
    expect(JSON.stringify(facts)).not.toContain(String(SECRET_AMOUNT));
  });

  it("lets Accounts see payment and statement figures", () => {
    const user = makePrincipal(["ACCOUNTANT"], { name: "Wanjiku Otieno" });
    const facts = stripUnauthorizedFacts(user, projectShipmentFacts(user, secretFile()));
    expect(facts.payments).toBeTruthy();
    expect(facts.statement).toBeTruthy();
    expect(facts.customsValue).toBeTruthy();
    expect(JSON.stringify(facts)).toContain("424,242.42");
  });

  it("lets Empty Return staff see transport and field-loading facts without money, and without changing navigation", () => {
    const user = makePrincipal(["EMPTY"], { name: "Grace Mwangi" });
    const facts = stripUnauthorizedFacts(user, projectShipmentFacts(user, emptyReturnFile(), new Date("2026-12-28T09:00:00.000Z")));
    const returns = facts.emptyReturns as {
      container: string;
      returned: boolean;
      carriedByTruck: string;
      driver: string;
      transporter: string;
      destination: string;
      gateOutDate: string | null;
      daysUnreturned: number | null;
    }[];
    expect(chatScope(user).empty).toBe(true);
    expect(chatScope(user).transport).toBe(false);
    expect(facts.assignedTrucks).toEqual(["KDT071R"]);
    expect(facts.gatePass).toEqual(["CGP-20261217-001"]);
    expect(facts.trips).toEqual([expect.objectContaining({ status: "DELIVERED", truck: "KDT071R", driver: "DEMO Driver", destination: "NAIROBI" })]);
    expect(returns[0]).toMatchObject({
      container: "PCIU8988001",
      returned: false,
      carriedByTruck: "KDT071R",
      driver: "DEMO Driver",
      transporter: "DEMO Hauliers",
      destination: "NAIROBI",
      gateOutDate: "2026-12-17",
      daysUnreturned: 11,
    });
    expect(returns[1]).toMatchObject({
      container: "DMOU9000001",
      returned: true,
      carriedByTruck: "KDT071R",
      daysUnreturned: null,
    });
    expect(facts.payments).toBeUndefined();
    expect(facts.statement).toBeUndefined();
    expect(facts.customsValue).toBeUndefined();
    expect(JSON.stringify(facts)).not.toContain(String(SECRET_AMOUNT));
    expect(JSON.stringify(facts)).not.toContain("424,242.42");
    expect(factsContainMoney(facts)).toBe(false);
    expect(fallbackAnswer(user, [facts], "")).toMatch(/PCIU8988001 carried by KDT071R/);
    expect(fallbackAnswer(user, [facts], "")).toMatch(/empty has not been returned for 11 days/);
    expect(systemPrompt(user, [facts])).toMatch(/truck plate/);
    expect(systemPrompt(user, [facts])).toMatch(/daysUnreturned/);
    expect(officeLinks(user).map((link) => link.href)).not.toContain("/transport");
  });

  it("extracts BL, container and truck tokens from a question", () => {
    const tokens = extractLookupTokens("Has DEMOBL-OPEN D.O been lodged for container DMOU7000001 on truck KAA 123A?");
    expect(tokens.codes).toEqual(expect.arrayContaining(["DEMOBL-OPEN", "DMOU7000001", "KAA123A"]));
  });

  it("extracts BLs even when punctuation, hyphens or spaces touch the number", () => {
    const samples = [
      "HUA607352500-what about this one",
      "BL:HUA607352500,",
      "(HUA607352500)",
      "HUA607352500?",
      "HUA 607352500",
      "HUA-607352500",
    ];
    for (const sample of samples) {
      expect(extractLookupTokens(sample).codes.map((code) => code.replace(/[^A-Z0-9]/gi, "")), sample).toContain("HUA607352500");
    }
    expect(extractLookupTokens("DEMOBL-OPEN").codes).toEqual(expect.arrayContaining(["DEMOBL-OPEN", "DEMOBLOPEN"]));
    expect(extractLookupTokens("DEMOBLOPEN").codes).toContain("DEMOBLOPEN");
    expect(extractLookupTokens("Who carried CSNU6749995?").codes).toContain("CSNU6749995");
    expect(extractLookupTokens("status of truck KDV 353D").codes).toContain("KDV353D");
  });

  it("treats consignee plus last BL digits as ERP shorthand, not off-topic", () => {
    const user = makePrincipal(["DELIVERY"], { name: "Hassan Ali" });
    expect(parseShipmentShorthand("Rongtai 133")).toEqual({ name: "Rongtai", digits: "133" });
    expect(parseShipmentShorthand("Rongtai 133 DO status")).toEqual({ name: "Rongtai", digits: "133" });
    expect(parseShipmentShorthand("status of Rongtai 133")).toEqual({ name: "Rongtai", digits: "133" });
    expect(parseShipmentShorthand("what about Rongtai 351")).toEqual({ name: "Rongtai", digits: "351" });
    expect(classifyAssistantQuestion(user, "Rongtai 133")).toBe("erp");
    expect(classifyAssistantQuestion(user, "what about Rongtai 351")).toBe("erp");
    expect(isBroadShipmentQuery("Rongtai 133")).toBe(true);
    expect(isBroadShipmentQuery("COSU6475039730 What about this")).toBe(true);
    expect(isBroadShipmentQuery("status of BL COSU6475039730")).toBe(true);
    expect(isBroadShipmentQuery("Is BL COSU6475039730 D.O lodged?")).toBe(false);
    expect(isBroadShipmentQuery("Has COSU6475039730 started discharging?")).toBe(false);
  });

  it("builds role-scoped A/B/C/D answers without money fields", () => {
    const updates = makePrincipal(["UPDATES"], { name: "Peter Otieno" });
    const delivery = makePrincipal(["DELIVERY"], { name: "Hassan Ali" });
    const facts = stripUnauthorizedFacts(updates, projectShipmentFacts(updates, secretFile()));
    const options = shipmentAspectOptions(updates, facts, "DEMOBL-OPEN");
    expect(options.map((item) => item.key)).toEqual(["A", "B", "C", "D"]);
    expect(options[0]?.label).toMatch(/Vessel/);
    expect(options[1]?.label).toMatch(/Entry/);
    expect(options.some((item) => /Vessel/.test(item.label))).toBe(true);
    expect(JSON.stringify(options)).not.toContain(String(SECRET_AMOUNT));
    const deliveryFacts = stripUnauthorizedFacts(delivery, projectShipmentFacts(delivery, secretFile()));
    const deliveryOptions = shipmentAspectOptions(delivery, deliveryFacts, "DEMOBL-OPEN");
    expect(deliveryOptions.some((item) => /D\.O/.test(item.label))).toBe(true);
    expect(deliveryOptions.some((item) => /Vessel/.test(item.label))).toBe(false);
    expect(deliveryOptions.every((item) => item.answer.length > 0)).toBe(true);
    expect(JSON.stringify(deliveryOptions)).not.toContain("424,242.42");
  });

  it("treats Customs Desk as the CUSTOMS role and lets Admin ask broader customs work", () => {
    expect(canAskBroaderCustomsWork(makePrincipal(["CUSTOMS"]))).toBe(true);
    expect(canAskBroaderCustomsWork(makePrincipal(["OWNER"]))).toBe(true);
    expect(canAskBroaderCustomsWork(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canAskBroaderCustomsWork(makePrincipal(["DELIVERY"]))).toBe(false);
    expect(canAskBroaderCustomsWork(makePrincipal(["UPDATES"]))).toBe(false);
    expect(canAskBroaderCustomsWork(makePrincipal(["ACCOUNTANT"]))).toBe(false);
    expect(chatScope(makePrincipal(["CUSTOMS"])).customs).toBe(true);
    expect(starterQuestions(makePrincipal(["CUSTOMS"])).join(" ")).toMatch(/HS|duty|ACD/i);
    expect(greetingFor(makePrincipal(["CUSTOMS"], { name: "Amina Customs" }))).toMatch(/HS code|duty/i);
  });
});

describe("AI Assistant topic gate", () => {
  it("handles greetings and help questions without treating them as ERP lookups", () => {
    const user = makePrincipal(["DELIVERY"], { name: "Hassan Ali" });
    expect(isGreetingMessage("Hello")).toBe(true);
    expect(isGreetingMessage("Good morning")).toBe(true);
    expect(isGreetingMessage("Hi what's up")).toBe(true);
    expect(isHelpMessage("What can I ask with my role?")).toBe(true);
    expect(classifyAssistantQuestion(user, "Hello")).toBe("greeting");
    expect(classifyAssistantQuestion(user, "Hi what's up")).toBe("greeting");
    expect(classifyAssistantQuestion(user, "What can I ask?")).toBe("help");
    expect(helpReply(user)).toMatch(/CargoKing ERP/);
    expect(helpReply(user)).toMatch(/D\.O|DEMOBL/);
    expect(courtesyReply(user, "Hi what's up")).toBe("Hey Hassan! All good — which BL, container, or truck can I check for you?");
  });

  it("treats English, Swahili and Arabic greetings, thanks and farewells as pure courtesies", () => {
    const greetings = [
      "hi", "hello", "hey", "yo", "sup", "what's up", "whats up", "wassup",
      "good morning", "good afternoon", "good evening", "gm", "morning", "afternoon", "evening",
      "how are you", "how are u", "how's it going", "hows it going", "how you doing",
      "hey there", "hi there", "hello there", "hi what's up", "hey what's up", "good morning how are you",
      "HI WHAT'S UP!!!", "  hello   there  👋", "hey bro", "hi boss", "hello assistant",
      "habari", "mambo", "sasa", "niaje", "jambo", "shikamoo", "hujambo", "vipi", "poa",
      "asalamu alaykum", "assalamu alaikum", "salam", "salaam",
    ];
    const thanks = ["thanks", "thank you", "thx", "ty", "asante", "shukran", "appreciate it", "ok", "okay", "got it", "cool", "great", "awesome", "alright", "noted", "thanks bro", "asante sana"];
    const farewells = ["see you", "bye", "goodbye", "kwaheri", "bye mate"];
    for (const message of greetings) {
      expect(isGreetingMessage(message), message).toBe(true);
      expect(courtesyKind(message), message).toMatch(/greeting|islamic/);
    }
    for (const message of thanks) {
      expect(courtesyKind(message), message).toBe("thanks");
    }
    for (const message of farewells) {
      expect(courtesyKind(message), message).toBe("farewell");
    }
    expect(courtesyKind("asalamu alaykum")).toBe("islamic");
    expect(courtesyKind("Assalamu Alaikum!")).toBe("islamic");
    expect(courtesyKind("salam bro")).toBe("islamic");
  });

  it("returns friendly personalized courtesy replies by role", () => {
    const delivery = makePrincipal(["DELIVERY"], { name: "Yusuf Ali" });
    const customs = makePrincipal(["CUSTOMS"], { name: "Amina Customs" });
    const admin = makePrincipal(["OWNER"], { name: "Office Admin" });
    expect(courtesyReply(delivery, "Hi what's up")).toBe("Hey Yusuf! All good — which BL, container, or truck can I check for you?");
    expect(courtesyReply(delivery, "habari")).toBe("Hey Yusuf! All good — which BL, container, or truck can I check for you?");
    expect(courtesyReply(customs, "good morning")).toBe("Hey Amina! All good — which BL, container, truck, or customs question can I help with?");
    expect(courtesyReply(admin, "hello")).toBe("Hey Office! All good — which BL, container, truck, or customs question can I help with?");
    expect(courtesyReply(delivery, "asalamu alaykum")).toBe("Wa alaykum salaam Yusuf! Which BL, container, or truck can I check for you?");
    expect(courtesyReply(delivery, "thanks")).toBe("You're welcome, Yusuf! Let me know whenever you need a BL, container, or truck checked.");
    expect(courtesyReply(delivery, "asante")).toBe("You're welcome, Yusuf! Let me know whenever you need a BL, container, or truck checked.");
    expect(courtesyReply(delivery, "bye")).toBe("Take care, Yusuf! I'm here whenever you need a shipment check.");
    expect(courtesyReply(delivery, "kwaheri")).toBe("Take care, Yusuf! I'm here whenever you need a shipment check.");
  });

  it("does not treat a greeting plus a real question as a pure courtesy", () => {
    const delivery = makePrincipal(["DELIVERY"], { name: "Hassan Ali" });
    expect(isGreetingMessage("Hi, is BL 123456 D.O lodged?")).toBe(false);
    expect(isGreetingMessage("Good morning, who carried MSCU1234567?")).toBe(false);
    expect(isGreetingMessage("Mambo, status of truck KDV 353D")).toBe(false);
    expect(classifyAssistantQuestion(delivery, "Hi, is BL 123456 D.O lodged?")).toBe("erp");
    expect(classifyAssistantQuestion(delivery, "Good morning, who carried MSCU1234567?")).toBe("erp");
    expect(classifyAssistantQuestion(delivery, "Mambo, status of truck KDV 353D")).toBe("erp");
    expect(classifyAssistantQuestion(delivery, "Hi, who won the Arsenal match?")).toBe("off-topic");
    expect(classifyAssistantQuestion(delivery, "Hello tell me a joke")).toBe("off-topic");
    expect(classifyAssistantQuestion(delivery, "Hey what's the weather in Nairobi?")).toBe("off-topic");
    expect(classifyAssistantQuestion(delivery, "Who won the football world cup?")).toBe("off-topic");
  });

  it("marks trivia, sport, recipes and coding as off-topic for D.O, Updates, Empty Return, Field Loading and Accounts", () => {
    const roles = ["DELIVERY", "UPDATES", "EMPTY", "TRANSPORT_CLERK", "ACCOUNTANT"] as const;
    const questions = [
      "Who won the football world cup?",
      "Give me a recipe for chicken stew",
      "Tell me a joke",
      "Write a python script to sort a list",
      "What is the capital of France?",
    ];
    for (const role of roles) {
      const user = makePrincipal([role], { name: "Hassan Ali" });
      for (const question of questions) {
        expect(classifyAssistantQuestion(user, question)).toBe("off-topic");
      }
      expect(offTopicReply(user)).toBe("Hey Hassan, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!");
      expect(systemPrompt(user, [])).toMatch(/Refuse any unrelated, personal, or general-knowledge question/);
      expect(systemPrompt(user, [])).toContain("Hey Hassan, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!");
    }
  });

  it("falls back cleanly in the off-topic refusal when the signed-in name is blank", () => {
    const user = makePrincipal(["DELIVERY"], { name: "   " });
    expect(offTopicReply(user)).toBe("Hey, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!");
  });

  it("keeps role shipment questions on the ERP path", () => {
    expect(classifyAssistantQuestion(makePrincipal(["DELIVERY"]), "Has the D.O for DEMOBL-OPEN been lodged?")).toBe("erp");
    expect(classifyAssistantQuestion(makePrincipal(["UPDATES"]), "Has DEMOBL-OPEN started discharging?")).toBe("erp");
    expect(classifyAssistantQuestion(makePrincipal(["EMPTY"]), "Who carried container DMOU9000001?")).toBe("erp");
    expect(classifyAssistantQuestion(makePrincipal(["TRANSPORT_CLERK"]), "Which trucks are assigned to DEMOBL-OPEN?")).toBe("erp");
    expect(classifyAssistantQuestion(makePrincipal(["ACCOUNTANT"]), "What payments are waiting on DEMOBL-REVIEW?")).toBe("erp");
    expect(classifyAssistantQuestion(makePrincipal(["DELIVERY"]), "Has MISSINGBL-999 been lodged?")).toBe("erp");
  });

  it("lets Customs Desk and Admin ask HS, duty and KRA questions with no BL", () => {
    const customs = makePrincipal(["CUSTOMS"]);
    const admin = makePrincipal(["OWNER"]);
    expect(classifyAssistantQuestion(customs, "What is the EAC CET duty rate for HS 8703.23?")).toBe("customs-work");
    expect(classifyAssistantQuestion(customs, "How does KRA iCMS treat IDF and RDL on an ACD?")).toBe("customs-work");
    expect(classifyAssistantQuestion(admin, "Explain Kenya Customs packing-list valuation for duty.")).toBe("customs-work");
    expect(systemPrompt(customs, [])).toMatch(/HS code, EAC CET duty/);
    expect(systemPrompt(admin, [])).toMatch(/even when LIVE_FACTS_JSON is empty/);
    expect(systemPrompt(customs, [])).toMatch(/Refuse completely non-work/);
    expect(systemPrompt(customs, [])).toContain(offTopicReply(customs));
  });

  it("still refuses blatant personal or trivia questions from Customs Desk", () => {
    const customs = makePrincipal(["CUSTOMS"], { name: "Amina Customs" });
    expect(classifyAssistantQuestion(customs, "Who won the football world cup?")).toBe("off-topic");
    expect(classifyAssistantQuestion(customs, "Give me a recipe for pilau")).toBe("off-topic");
    expect(classifyAssistantQuestion(customs, "Tell me a joke")).toBe("off-topic");
    expect(offTopicReply(customs)).toBe("Hey Amina, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!");
    expect(systemPrompt(customs, [])).toContain("Hey Amina, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!");
    expect(AI_CHAT_NOT_FOUND_NOTICE).toMatch(/No matching BL, container or truck/);
  });

  it("treats HS and duty questions from non-Customs roles as off-topic", () => {
    expect(classifyAssistantQuestion(makePrincipal(["DELIVERY"]), "What is the EAC CET duty rate for HS 8703.23?")).toBe("off-topic");
    expect(classifyAssistantQuestion(makePrincipal(["ACCOUNTANT"]), "How is Kenya Customs VAT calculated?")).toBe("off-topic");
  });
});

describe("AI Assistant daily limit and Nairobi midnight", () => {
  it("defaults to 30 and reads AI_CHAT_DAILY_LIMIT", () => {
    expect(dailyLimitFrom(undefined, {})).toBe(30);
    expect(dailyLimitFrom(undefined, { AI_CHAT_DAILY_LIMIT: "12" })).toBe(12);
    expect(dailyLimitFrom(8, { AI_CHAT_DAILY_LIMIT: "12" })).toBe(8);
    expect(remainingMessages(1, 30)).toBe(29);
  });

  it("keeps the Nairobi day until 21:00 UTC and then rolls at midnight EAT", () => {
    expect(nairobiDayKey(new Date("2026-12-27T20:59:59.000Z"))).toBe("2026-12-27");
    expect(nairobiDayKey(new Date("2026-12-27T21:00:00.000Z"))).toBe("2026-12-28");
    expect(nextNairobiMidnightIso(new Date("2026-12-27T20:59:59.000Z"))).toBe("2026-12-27T21:00:00.000Z");
    expect(nextNairobiMidnightIso(new Date("2026-12-27T21:00:00.000Z"))).toBe("2026-12-28T21:00:00.000Z");
  });

  it("explains the limit and the midnight EAT reset", () => {
    expect(limitReachedMessage(30)).toMatch(/30 messages/);
    expect(limitReachedMessage(30)).toMatch(/midnight East Africa Time/);
    expect(AI_CHAT_NO_KEY_NOTICE).toMatch(/XAI_API_KEY/);
  });
});
