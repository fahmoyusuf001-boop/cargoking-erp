/** Role-scoped, read-only AI Assistant helpers. Live ERP facts are projected here before any model call. */

import { daysBetween, nairobiToday } from "@/lib/dates";
import { clientLabel, clearanceLabel, doCurrentStatus } from "@/lib/office";
import { isSuperAdmin } from "@/lib/account-guards";
import {
  can,
  canSeeDeposits,
  canSeeFieldLoading,
  canSeeFuelRecords,
  canUseCustoms,
  isAdmin,
  isFuelOnlyUser,
  type Principal,
} from "@/lib/permissions";
import { detectAiProvider } from "@/lib/duty/ai-plan";
import { deliveredCovered, doIssuedOnDeliveryTab, entryRegistered, fieldLoadPack, queueBucket } from "@/lib/field-loading";
import { isoDate } from "@/lib/dates";

export const DEFAULT_AI_CHAT_DAILY_LIMIT = 30;
export const AI_CHAT_LIMIT_SETTING_KEY = "aiChatDailyLimit";
export const AI_CHAT_NO_KEY_NOTICE =
  "An AI API key is not configured yet. Add XAI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY on Render. I can still read live ERP records your role is allowed to see.";
export const AI_CHAT_READ_ONLY_NOTICE = "This assistant is read-only. It cannot edit, approve, or delete any ERP record.";
export const AI_CHAT_NOT_FOUND_NOTICE =
  "No matching BL, container or truck was found on the live ERP for your role. Check the number and try again.";
export const AI_CHAT_CUSTOMS_NO_KEY_NOTICE =
  "An AI API key is not configured yet. Add XAI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY on Render. Customs Desk questions need a configured AI key. I can still look up a live BL, container or truck if you name one.";

export type AssistantIntent = "greeting" | "help" | "off-topic" | "erp" | "customs-work";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ChatScope = {
  updates: boolean;
  delivery: boolean;
  fieldLoading: boolean;
  transport: boolean;
  empty: boolean;
  accounts: boolean;
  admin: boolean;
  customs: boolean;
  fuel: boolean;
  deposits: boolean;
  deliveryMoney: boolean;
  accountsMoney: boolean;
};

export type LookupTokens = { codes: string[]; names: string[] };
export type ShipmentShorthand = { name: string; digits: string };
export type ChatChoice = { key: string; label: string; value: string };
export type ChatOption = { key: string; label: string; answer: string };

export type LiveShipmentRecord = {
  id: string;
  blNumber: string;
  officeClient?: string | null;
  officeClientOther?: string | null;
  cargoType: string;
  vessel?: string | null;
  voyage?: string | null;
  eta?: Date | string | null;
  arrivalDate?: Date | string | null;
  vesselArrivedAt?: Date | string | null;
  dischargeDate?: Date | string | null;
  dischargeStatus?: string | null;
  dischargedCount?: number | null;
  gateInDate?: Date | string | null;
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  entryStation?: string | null;
  clearanceStation?: string | null;
  clearanceStationOther?: string | null;
  customsValue?: { toString(): string } | number | null;
  consignee?: { name: string } | null;
  client?: { name: string } | null;
  containers: {
    number: string;
    size: string;
    dischargeDate?: Date | string | null;
    gatedInDate?: Date | string | null;
    emptyReturn?: { dateReturned?: Date | string | null; confirmedBy?: string | null; depot?: string | null; dropConfirmed?: boolean | null } | null;
  }[];
  doRecord?: {
    paid?: boolean | null;
    lodged?: boolean | null;
    issued?: boolean | null;
    telexConfirmed?: boolean | null;
    doExpiry?: Date | string | null;
    guaranteeExpiry?: Date | string | null;
    lodgedAt?: Date | string | null;
    issuedAt?: Date | string | null;
  } | null;
  payments?: {
    kind: string;
    chargeType: string;
    amount: { toString(): string } | number;
    currency: string;
    status: string;
    paidAmount?: { toString(): string } | number | null;
  }[];
  accounting?: {
    portCfs: { toString(): string } | number;
    shippingAmount: { toString(): string } | number;
    shippingCurrency: string;
    kraFacilitation: { toString(): string } | number;
    operations: { toString(): string } | number;
    transportation: { toString(): string } | number;
    extraTransport: { toString(): string } | number;
    entryNumber?: string | null;
  } | null;
  fieldLoadings?: {
    loadedOn?: Date | string | null;
    trucks?: string | null;
    transportCompany?: string | null;
    gateOutAt?: Date | string | null;
    gatePass?: { reference: string; location: string } | null;
    lines: {
      containerNumber: string;
      plate: string;
      ownerName?: string | null;
      gateOutAt?: Date | string | null;
      truck?: {
        registration?: string | null;
        transporterName?: string | null;
        ownerName?: string | null;
        ownerCompany?: string | null;
        driver?: { name?: string | null; phone?: string | null } | null;
      } | null;
    }[];
  }[];
  trips?: {
    status: string;
    destinationName?: string | null;
    outsideTransporter?: string | null;
    baseRate?: { toString(): string } | number | null;
    extraTransport?: { toString(): string } | number | null;
    fuelTotal?: { toString(): string } | number | null;
    driverMileage?: boolean | null;
    driverMileageAmount?: { toString(): string } | number | null;
    netOwed?: { toString(): string } | number | null;
    container?: { number: string } | null;
    truck?: {
      registration: string;
      transporterName?: string | null;
      ownerName?: string | null;
      ownerCompany?: string | null;
      driver?: { name?: string | null; phone?: string | null } | null;
    } | null;
    driver?: { name?: string | null; phone?: string | null } | null;
  }[];
};

const STOP = new Set([
  "about", "after", "again", "been", "being", "could", "does", "doing", "have", "having", "here", "just",
  "please", "shall", "should", "that", "their", "there", "these", "they", "this", "those", "what", "when",
  "where", "which", "while", "with", "would", "your", "from", "into", "than", "then", "them", "were",
  "will", "status", "shipment", "container", "vessel", "truck", "loading", "delivery", "order", "entry",
  "registered", "station", "discharge", "discharging", "started", "count", "plan", "gate", "pass",
  "awaiting", "delivered", "assigned", "today", "file", "files", "tell", "show", "check", "whether",
]);

export function chatScope(user: Principal): ChatScope {
  const admin = isAdmin(user) || isSuperAdmin(user);
  const delivery = admin || can(user, "DELIVERY", "view");
  const accounts = admin || can(user, "ACCOUNTS", "view");
  return {
    updates: admin || can(user, "CLEARING", "view") || can(user, "CLEARING", "edit"),
    delivery,
    fieldLoading: canSeeFieldLoading(user),
    transport: admin || can(user, "TRANSPORT", "view"),
    empty: admin || can(user, "EMPTY", "view"),
    accounts,
    admin,
    customs: canUseCustoms(user),
    fuel: canSeeFuelRecords(user),
    deposits: canSeeDeposits(user),
    deliveryMoney: delivery,
    accountsMoney: accounts,
  };
}

export function canUseAiChat(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (user.roleKeys.includes("CLIENT")) return false;
  if (isFuelOnlyUser(user)) return false;
  return true;
}

export function allowedModuleLabels(user: Principal): string[] {
  const scope = chatScope(user);
  const labels: string[] = [];
  if (scope.updates) labels.push("Updates");
  if (scope.delivery) labels.push("Delivery Order");
  if (scope.transport) labels.push("Transport");
  if (scope.empty) labels.push("Empty Return");
  if (scope.fieldLoading) labels.push("Field Loading");
  if (scope.accounts) labels.push("Accounting");
  if (scope.customs) labels.push("Customs Desk");
  if (scope.fuel) labels.push("Fuel Records");
  if (scope.admin) labels.push("Admin");
  return labels;
}

export function canAskBroaderCustomsWork(user: Principal): boolean {
  return chatScope(user).customs;
}

export function staffFirstName(user: Principal): string {
  return user.name.trim().split(/\s+/).filter(Boolean)[0] || "";
}

export function greetingFor(user: Principal): string {
  const first = staffFirstName(user) || user.name;
  const modules = allowedModuleLabels(user);
  const moduleText = modules.length ? modules.join(", ") : "no office module yet";
  const customsHint = canAskBroaderCustomsWork(user)
    ? " You can also ask Kenya Customs, KRA, HS code, duty and clearance questions."
    : "";
  return `Hello ${first}. I can look up live CargoKing ERP status for the modules on your account: ${moduleText}. Ask about a BL, container, consignee, vessel or truck.${customsHint} ${AI_CHAT_READ_ONLY_NOTICE}`;
}

export function starterQuestions(user: Principal): string[] {
  const scope = chatScope(user);
  if (scope.admin) {
    return [
      "What is the D.O status of DEMOBL-OPEN?",
      "Has DEMOBL-WAIT started discharging?",
      "Which trucks are assigned on Field Loading?",
    ];
  }
  if (scope.delivery && !scope.updates) {
    return [
      "Has the D.O for DEMOBL-OPEN been lodged?",
      "Is DEMOBL-URGENT D.O issued or still out?",
      "What is the entry registration and station for DEMOBL-FRESH?",
    ];
  }
  if (scope.updates && !scope.delivery) {
    return [
      "Has the vessel for DEMOBL-WAIT started discharging?",
      "What is the ETA and container count for DEMOBL-C20?",
      "What is the discharge status of DEMOBL-WAIT?",
    ];
  }
  if (scope.accounts && !scope.delivery) {
    return [
      "What payments are waiting on DEMOBL-REVIEW?",
      "Has DEMOBL-OPEN shipping been paid?",
      "What is the statement status of DEMOBL-BACK?",
    ];
  }
  if (scope.empty && !scope.updates && !scope.delivery) {
    return [
      "Who carried container DMOU9000001?",
      "Has DEMOBL-BACK been returned, and which truck carried it?",
      "Is DEMOBL-OPEN still waiting on empty return?",
    ];
  }
  if (scope.customs && !scope.updates && !scope.delivery && !scope.accounts && !scope.empty && !scope.transport) {
    return [
      "What is the EAC CET duty rate for HS 8703.23?",
      "How is ACD calculated for a Kenya Customs entry?",
      "Look up DEMOBL-WAIT",
    ];
  }
  if (scope.transport || scope.fieldLoading) {
    return [
      "What is the Field Loading status of DEMOBL-OPEN?",
      "Is DEMOBL-LATE awaiting gate out or delivered?",
      "Which trucks are assigned to DEMOBL-OPEN?",
    ];
  }
  return [
    "What can I ask with my role?",
    "Look up DEMOBL-WAIT",
    "Look up container DMOU1000001",
  ];
}

export function nairobiDayKey(now = new Date()): string {
  return nairobiToday(now);
}

export function nextNairobiMidnightIso(now = new Date()): string {
  const today = nairobiDayKey(now);
  const [year, month, day] = today.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1) - 3 * 60 * 60 * 1000);
  return next.toISOString();
}

export function parseDailyLimit(value: unknown): number | null {
  const raw = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(raw) || raw < 1 || raw > 500) return null;
  return raw;
}

export function dailyLimitFrom(setting: unknown, env: NodeJS.ProcessEnv = process.env): number {
  return parseDailyLimit(setting) ?? parseDailyLimit(env.AI_CHAT_DAILY_LIMIT) ?? DEFAULT_AI_CHAT_DAILY_LIMIT;
}

export function remainingMessages(used: number, limit: number): number {
  return Math.max(0, limit - Math.max(0, used));
}

export function limitReachedMessage(limit: number): string {
  return `You have reached today's AI Assistant limit of ${limit} messages. The count resets at midnight East Africa Time (Africa/Nairobi).`;
}

const LOOKUP_WORD = /^(what|about|this|one|status|please|the|and|for|with|from|that|have|has|been|who|carried|tell|show|check|whats|which|where|when|why|how|just|need|know|file|files)$/i;

export function compactLookupCode(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function codeLookupVariants(code: string): string[] {
  const compact = compactLookupCode(code);
  const variants = new Set<string>([code.toUpperCase(), compact]);
  const split = compact.match(/^([A-Z]{2,})(\d{4,}[A-Z0-9]*)$/);
  if (split) variants.add(`${split[1]}-${split[2]}`);
  if (code.includes("-") || code.includes("/")) variants.add(compact);
  return [...variants].filter(Boolean);
}

function normalizeLookupText(message: string): string {
  return message
    .replace(/[:;,?()[\]{}'"`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLookupWord(value: string): boolean {
  const lower = value.toLowerCase();
  return STOP.has(lower) || LOOKUP_WORD.test(lower);
}

function keepHyphenatedCode(token: string): boolean {
  const parts = token.split(/[-\/]/).filter(Boolean);
  if (parts.length < 2) return false;
  if (parts.some((part) => isLookupWord(part))) return false;
  return parts.every((part) => /^[A-Z0-9]+$/.test(part));
}

export function parseShipmentShorthand(message: string): ShipmentShorthand | null {
  const text = normalizeLookupText(message);
  const match = text.match(/\b([A-Za-z][A-Za-z0-9&.'-]{1,40})\s+(?:bl\s+)?(\d{3,6})\b/i);
  if (!match) return null;
  const name = match[1].trim();
  if (name.length < 3 || isLookupWord(name) || /^(bl|do|eta|kra|hs)$/i.test(name)) return null;
  if (extractLookupTokensWithoutShorthand(text).codes.length) return null;
  return { name, digits: match[2] };
}

function extractLookupTokensWithoutShorthand(message: string): LookupTokens {
  const text = normalizeLookupText(message);
  const upper = text.toUpperCase();
  const codes = new Set<string>();
  const names = new Set<string>();
  for (const match of upper.matchAll(/\b[A-Z]{4}\s*\d{7}\b/g)) {
    codes.add(compactLookupCode(match[0]));
  }
  for (const match of upper.matchAll(/\bK[A-Z]{2}\s*\d{3}\s*[A-Z]\b/g)) {
    codes.add(compactLookupCode(match[0]));
  }
  for (const match of upper.matchAll(/\b[A-Z]{2,4}\s+\d{6,12}\b/g)) {
    codes.add(compactLookupCode(match[0]));
  }
  for (const match of upper.matchAll(/\b[A-Z]{2,}\d{4,}[A-Z0-9]*\b/g)) {
    codes.add(match[0]);
  }
  for (const match of upper.matchAll(/\b[A-Z0-9]+(?:[\-\/][A-Z0-9]+)+\b/g)) {
    if (!keepHyphenatedCode(match[0])) continue;
    codes.add(match[0]);
    codes.add(compactLookupCode(match[0]));
  }
  if (/^[A-Z0-9]{8,}$/.test(upper) && !isLookupWord(upper)) {
    codes.add(upper);
  }
  const words = text.split(/[^A-Za-z0-9\-\/]+/).map((word) => word.trim()).filter(Boolean);
  for (const word of words) {
    const compact = compactLookupCode(word);
    if ([...codes].some((code) => compactLookupCode(code) === compact)) continue;
    if (word.length < 4) continue;
    if (isLookupWord(word)) continue;
    if (/^\d+$/.test(word)) continue;
    names.add(word);
  }
  return { codes: [...codes].slice(0, 8), names: [...names].slice(0, 6) };
}

export function extractLookupTokens(message: string): LookupTokens {
  return extractLookupTokensWithoutShorthand(message);
}

function tidyQuestion(message: string): string {
  return message.trim().replace(/[!?.]+$/g, "").replace(/\s+/g, " ");
}

const HELP_ONLY = /^(help|what can i ask( with my role)?|what can you do|what do you do|what are you( for)?|who are you|how do i use (this|you|the assistant))$/i;

export type CourtesyKind = "islamic" | "thanks" | "farewell" | "greeting";

const COURTESY_FILLERS = new Set([
  "bro", "bruh", "boss", "assistant", "there", "mate", "friend", "team", "sana",
]);

const COURTESY_PHRASES = ([
  { kind: "islamic", tokens: ["asalamu", "alaykum"] },
  { kind: "islamic", tokens: ["assalamu", "alaikum"] },
  { kind: "islamic", tokens: ["assalamu", "alaykum"] },
  { kind: "islamic", tokens: ["asalamu", "alaikum"] },
  { kind: "islamic", tokens: ["asalaam", "alaikum"] },
  { kind: "islamic", tokens: ["as", "salamu", "alaykum"] },
  { kind: "islamic", tokens: ["salam"] },
  { kind: "islamic", tokens: ["salaam"] },
  { kind: "farewell", tokens: ["see", "you"] },
  { kind: "farewell", tokens: ["good", "bye"] },
  { kind: "farewell", tokens: ["goodbye"] },
  { kind: "farewell", tokens: ["kwaheri"] },
  { kind: "farewell", tokens: ["bye"] },
  { kind: "thanks", tokens: ["thank", "you"] },
  { kind: "thanks", tokens: ["appreciate", "it"] },
  { kind: "thanks", tokens: ["got", "it"] },
  { kind: "thanks", tokens: ["thanks"] },
  { kind: "thanks", tokens: ["thankyou"] },
  { kind: "thanks", tokens: ["asante"] },
  { kind: "thanks", tokens: ["shukran"] },
  { kind: "thanks", tokens: ["noted"] },
  { kind: "thanks", tokens: ["alright"] },
  { kind: "thanks", tokens: ["awesome"] },
  { kind: "thanks", tokens: ["great"] },
  { kind: "thanks", tokens: ["okay"] },
  { kind: "thanks", tokens: ["cool"] },
  { kind: "thanks", tokens: ["thx"] },
  { kind: "thanks", tokens: ["ok"] },
  { kind: "thanks", tokens: ["ty"] },
  { kind: "greeting", tokens: ["good", "morning"] },
  { kind: "greeting", tokens: ["good", "afternoon"] },
  { kind: "greeting", tokens: ["good", "evening"] },
  { kind: "greeting", tokens: ["how", "are", "you"] },
  { kind: "greeting", tokens: ["how", "are", "u"] },
  { kind: "greeting", tokens: ["hows", "it", "going"] },
  { kind: "greeting", tokens: ["how", "you", "doing"] },
  { kind: "greeting", tokens: ["whats", "up"] },
  { kind: "greeting", tokens: ["what", "up"] },
  { kind: "greeting", tokens: ["wassup"] },
  { kind: "greeting", tokens: ["hello"] },
  { kind: "greeting", tokens: ["morning"] },
  { kind: "greeting", tokens: ["afternoon"] },
  { kind: "greeting", tokens: ["evening"] },
  { kind: "greeting", tokens: ["habari"] },
  { kind: "greeting", tokens: ["mambo"] },
  { kind: "greeting", tokens: ["hujambo"] },
  { kind: "greeting", tokens: ["shikamoo"] },
  { kind: "greeting", tokens: ["niaje"] },
  { kind: "greeting", tokens: ["jambo"] },
  { kind: "greeting", tokens: ["sasa"] },
  { kind: "greeting", tokens: ["vipi"] },
  { kind: "greeting", tokens: ["poa"] },
  { kind: "greeting", tokens: ["hey"] },
  { kind: "greeting", tokens: ["sup"] },
  { kind: "greeting", tokens: ["hi"] },
  { kind: "greeting", tokens: ["yo"] },
  { kind: "greeting", tokens: ["gm"] },
] as { kind: CourtesyKind; tokens: string[] }[]).sort((left, right) => right.tokens.length - left.tokens.length);

function normalizeCourtesyText(message: string): string {
  return message
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[''`´]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchCourtesyPhrase(tokens: string[], index: number): { kind: CourtesyKind; length: number } | null {
  for (const phrase of COURTESY_PHRASES) {
    if (index + phrase.tokens.length > tokens.length) continue;
    if (phrase.tokens.every((token, offset) => tokens[index + offset] === token)) {
      return { kind: phrase.kind, length: phrase.tokens.length };
    }
  }
  return null;
}

function pickCourtesyKind(kinds: CourtesyKind[]): CourtesyKind {
  if (kinds.includes("islamic")) return "islamic";
  if (kinds.includes("farewell")) return "farewell";
  if (kinds.includes("greeting")) return "greeting";
  return "thanks";
}

export function courtesyKind(message: string): CourtesyKind | null {
  const text = normalizeCourtesyText(message);
  if (!text || text.length > 80) return null;
  const tokens = text.split(" ");
  const kinds: CourtesyKind[] = [];
  let index = 0;
  while (index < tokens.length) {
    if (COURTESY_FILLERS.has(tokens[index])) {
      index += 1;
      continue;
    }
    const matched = matchCourtesyPhrase(tokens, index);
    if (!matched) return null;
    kinds.push(matched.kind);
    index += matched.length;
  }
  return kinds.length ? pickCourtesyKind(kinds) : null;
}

const ERP_CONTEXT = /\b(b\/?l|bill of lading|container|containers|vessel|voyage|eta|discharge|discharg\w*|d\.?\s*o\.?|delivery order|telex|entry|registered|registration|station|gate[\s-]?in|gate[\s-]?pass|gate[\s-]?out|empty return|returned|depot|consignee|shipment|shipments|shipping|lodged|issued|field loading|loading|loaded|truck|trucks|plate|transporter|driver|trip|trips|payment|payments|statement|paid|awaiting|delivered|cargo|file|files)\b/i;
const CUSTOMS_WORK = /\b(customs|kra|icms|i-cms|hs\s*codes?|harmonized|tariff|cet|eac|duty|duties|excise|vat|idf|rdl|acd|packing[\s-]?lists?|valuation|clearance|import duty|cif|fob|previous values|declaration|idf fee|railway development|import declaration|used vehicle|crsp)\b/i;
const HS_CODE = /\b\d{4}(?:\.\d{2}){1,3}\b/;
const OFF_TOPIC = [
  /\b(football|soccer|premier league|world cup|nba|cricket|manchester united|arsenal|chelsea|liverpool|messi|ronaldo)\b/i,
  /\b(recipe|recipes|how (do i|to) cook|ingredients for)\b/i,
  /\b(tell me a joke|jokes?|funny story|make me laugh)\b/i,
  /\b(homework|write (me )?(an? )?(essay|poem|song)|solve this math)\b/i,
  /\b(javascript|typescript|python code|write (me )?(some )?code|debug this (function|code)|leetcode)\b/i,
  /\b(personal advice|relationship advice|dating advice|girlfriend|boyfriend)\b/i,
  /\b(politics|election|who should i vote)\b/i,
  /\b(movie|netflix|celebrity|entertainment news)\b/i,
  /\b(capital of|who invented|trivia|general knowledge)\b/i,
  /\b(weather (today|tomorrow|in)|horoscope)\b/i,
  /\b(write (me )?(an? )?(email|letter|cv|resume))\b/i,
  /\b(chat with me|i(?:'m| am) bored|tell me about yourself)\b/i,
];

export function isGreetingMessage(message: string): boolean {
  return courtesyKind(message) !== null;
}

export function isHelpMessage(message: string): boolean {
  const text = tidyQuestion(message);
  if (!text) return false;
  if (HELP_ONLY.test(text)) return true;
  return text.length <= 60 && /\bwhat can i ask\b/i.test(text);
}

export function hasErpShipmentContext(message: string): boolean {
  const tokens = extractLookupTokens(message);
  return tokens.codes.length > 0 || Boolean(parseShipmentShorthand(message)) || ERP_CONTEXT.test(message);
}

const SPECIFIC_ASPECT = /\b(d\.?\s*o\.?|delivery order|lodged|issued|telex|release|entry|registered|registration|vessel|voyage|eta|arriv\w*|discharge|discharg\w*|gate[\s-]?in|gate[\s-]?out|gate[\s-]?pass|loading|loaded|trucks?|plates?|drivers?|empty return|returned|unreturned|who carried|payments?|paid|statements?)\b/i;

export function isBroadShipmentQuery(message: string): boolean {
  return !SPECIFIC_ASPECT.test(message);
}

export function hasCustomsWorkContext(message: string): boolean {
  return CUSTOMS_WORK.test(message) || HS_CODE.test(message);
}

export function isObviousOffTopic(message: string): boolean {
  return OFF_TOPIC.some((pattern) => pattern.test(message));
}

export function classifyAssistantQuestion(user: Principal, message: string): AssistantIntent {
  if (isGreetingMessage(message)) return "greeting";
  if (isHelpMessage(message)) return "help";
  const broader = canAskBroaderCustomsWork(user);
  const erp = hasErpShipmentContext(message);
  const customsWork = broader && hasCustomsWorkContext(message);
  if (isObviousOffTopic(message) && !erp && !customsWork) return "off-topic";
  if (customsWork) return "customs-work";
  if (erp) return "erp";
  if (broader && !isObviousOffTopic(message)) return "customs-work";
  return "off-topic";
}

export function offTopicReply(user: Principal): string {
  const firstName = staffFirstName(user);
  const hey = firstName ? `Hey ${firstName}` : "Hey";
  return `${hey}, what you just asked is not work related. Let Boss AYG not catch us gossiping bruh. Work only!`;
}

export function courtesyReply(user: Principal, message: string): string {
  const kind = courtesyKind(message) ?? "greeting";
  const firstName = staffFirstName(user);
  if (kind === "islamic") {
    return firstName
      ? `Wa alaykum salaam ${firstName}! Which BL, container, or truck can I check for you?`
      : "Wa alaykum salaam! Which BL, container, or truck can I check for you?";
  }
  if (kind === "thanks") {
    return firstName
      ? `You're welcome, ${firstName}! Let me know whenever you need a BL, container, or truck checked.`
      : "You're welcome! Let me know whenever you need a BL, container, or truck checked.";
  }
  if (kind === "farewell") {
    return firstName
      ? `Take care, ${firstName}! I'm here whenever you need a shipment check.`
      : "Take care! I'm here whenever you need a shipment check.";
  }
  const hey = firstName ? `Hey ${firstName}` : "Hey";
  return canAskBroaderCustomsWork(user)
    ? `${hey}! All good — which BL, container, truck, or customs question can I help with?`
    : `${hey}! All good — which BL, container, or truck can I check for you?`;
}

export function notFoundReply(): string {
  return AI_CHAT_NOT_FOUND_NOTICE;
}

export function helpReply(user: Principal): string {
  const examples = starterQuestions(user).slice(0, 3).join(" · ");
  return `${greetingFor(user)} For example: ${examples}`;
}

function moneyText(value: { toString(): string } | number | null | undefined): string | null {
  if (value == null || value === "") return null;
  const amount = Number(value.toString());
  if (!Number.isFinite(amount)) return String(value);
  return amount.toLocaleString("en-KE", { maximumFractionDigits: 2 });
}

function dischargeLabel(status: string | null | undefined, count: number | null | undefined, total: number): string {
  if ((status || "NONE_DISCHARGED") !== "DISCHARGED") return "NONE DISCHARGED";
  if (count != null && total > 0 && count < total) return `PARTIAL DISCHARGE (${count} of ${total})`;
  return count != null ? `DISCHARGED (${count}${total ? ` of ${total}` : ""})` : "DISCHARGED";
}

function loadingLabel(row: LiveShipmentRecord): string {
  const loaded = Boolean(row.fieldLoadings?.length);
  const bucket = queueBucket({
    entryStatus: row.entryStatus,
    officeEntryNumber: row.officeEntryNumber,
    issued: row.doRecord?.issued,
    loaded,
    gateInDate: row.gateInDate,
    dischargeDate: row.dischargeDate,
    containers: row.containers.map((container) => ({ gatedInDate: container.gatedInDate, dischargeDate: container.dischargeDate })),
  });
  const packs = (row.fieldLoadings || []).map((loading) => fieldLoadPack(loading));
  const recorded = row.containers.map((container) => container.number);
  if (loaded && deliveredCovered(recorded, packs)) return "Delivered";
  if (loaded && packs.some((pack) => pack.gatedContainers.length > 0 && !pack.gatedOut)) return "Awaiting gate out";
  if (loaded) return "Gate pass / loaded, awaiting gate out";
  if (bucket === "pending") return "Pending loading";
  if (bucket === "awaiting") return "Awaiting loading";
  if (bucket === "delivered") return "Delivered";
  return "Not ready for loading";
}

function containerKey(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, "").toUpperCase();
}

function uniqueText(values: (string | null | undefined)[]): string {
  const unique = [...new Set(values.map((value) => (value || "").trim()).filter(Boolean))];
  return unique.length === 1 ? unique[0] : "";
}

function transporterLabel(input: {
  transportCompany?: string | null;
  ownerName?: string | null;
  outsideTransporter?: string | null;
  truck?: { transporterName?: string | null; ownerName?: string | null; ownerCompany?: string | null } | null;
}): string {
  return (input.transportCompany || "").trim()
    || (input.ownerName || "").trim()
    || (input.outsideTransporter || "").trim()
    || (input.truck?.transporterName || "").trim()
    || (input.truck?.ownerCompany || "").trim()
    || (input.truck?.ownerName || "").trim();
}

function matchContainerTransport(row: LiveShipmentRecord, containerNumber: string) {
  const key = containerKey(containerNumber);
  let loading = (row.fieldLoadings || []).find((item) => item.lines.some((line) => containerKey(line.containerNumber) === key));
  const line = loading?.lines.find((item) => containerKey(item.containerNumber) === key);
  if (!loading && (row.fieldLoadings || []).length === 1) loading = row.fieldLoadings?.[0];
  const trip = (row.trips || []).find((item) => containerKey(item.container?.number) === key)
    || ((row.trips || []).length === 1 && row.containers.length === 1 ? row.trips?.[0] : undefined);
  const loadingTrucks = (loading?.trucks || "").split(/[,\s]+/).map((item) => item.trim()).filter(Boolean);
  const carriedByTruck = (line?.plate || "").trim()
    || (line?.truck?.registration || "").trim()
    || uniqueText(loadingTrucks)
    || uniqueText((row.fieldLoadings || []).flatMap((item) => [item.trucks || "", ...item.lines.map((entry) => entry.plate)]))
    || (trip?.truck?.registration || "").trim()
    || uniqueText((row.trips || []).map((item) => item.truck?.registration));
  const driver = (trip?.driver?.name || trip?.truck?.driver?.name || line?.truck?.driver?.name || "").trim();
  const driverPhone = (trip?.driver?.phone || trip?.truck?.driver?.phone || line?.truck?.driver?.phone || "").trim();
  const transporter = transporterLabel({
    transportCompany: loading?.transportCompany,
    ownerName: line?.ownerName,
    outsideTransporter: trip?.outsideTransporter,
    truck: line?.truck || trip?.truck,
  });
  return {
    carriedByTruck,
    driver,
    driverPhone,
    transporter,
    destination: (trip?.destinationName || "").trim(),
    gateOutAt: line?.gateOutAt || loading?.gateOutAt || null,
    tripStatus: trip?.status || "",
  };
}

function seesTransportOps(scope: ChatScope): boolean {
  return scope.fieldLoading || scope.transport || scope.empty || scope.admin;
}

export function projectShipmentFacts(user: Principal, row: LiveShipmentRecord, now = new Date()): Record<string, unknown> {
  const scope = chatScope(user);
  const facts: Record<string, unknown> = {
    blNumber: row.blNumber,
    consignee: row.consignee?.name || "",
    client: clientLabel(row.officeClient, row.officeClientOther),
    cargoType: row.cargoType,
  };

  if (scope.updates || scope.delivery || scope.accounts || scope.admin || scope.empty || scope.fieldLoading) {
    facts.containerCount = row.containers.length;
    facts.containerNumbers = row.containers.map((container) => container.number);
  }

  if (scope.updates || scope.accounts || scope.admin) {
    facts.vessel = row.vessel || "";
    facts.voyage = row.voyage || "";
    facts.eta = isoDate(row.eta);
    facts.arrivalDate = isoDate(row.arrivalDate);
    facts.vesselArrived = Boolean(row.vesselArrivedAt);
    facts.dischargeStatus = dischargeLabel(row.dischargeStatus, row.dischargedCount, row.containers.length);
    facts.dischargedCount = row.dischargedCount ?? 0;
    facts.dischargeDate = isoDate(row.dischargeDate);
    facts.gateInDate = isoDate(row.gateInDate);
  }

  if (scope.updates || scope.delivery || scope.fieldLoading || scope.accounts || scope.admin) {
    facts.entryRegistered = entryRegistered(row);
    facts.entryStatus = row.entryStatus || (entryRegistered(row) ? "REGISTERED" : "PENDING");
    facts.entryNumber = row.officeEntryNumber || "";
    facts.entryStation = row.entryStation || "";
    facts.station = clearanceLabel(row.clearanceStation, row.clearanceStationOther);
  }

  if (scope.delivery || scope.accounts || scope.admin) {
    facts.gateInDate = isoDate(row.gateInDate);
    facts.dischargeDate = isoDate(row.dischargeDate);
    facts.doPaid = Boolean(row.doRecord?.paid);
    facts.doLodged = Boolean(row.doRecord?.lodged);
    facts.doIssued = Boolean(row.doRecord?.issued);
    facts.doIssuedOnDeliveryTab = doIssuedOnDeliveryTab({
      issued: row.doRecord?.issued,
      gateInDate: row.gateInDate,
      dischargeDate: row.dischargeDate,
      containers: row.containers.map((container) => ({ gatedInDate: container.gatedInDate, dischargeDate: container.dischargeDate })),
    });
    facts.doStatus = row.doRecord?.issued ? "D.O Issued / out" : doCurrentStatus({ lodged: row.doRecord?.lodged, telexConfirmed: row.doRecord?.telexConfirmed });
    facts.telexConfirmed = row.doRecord?.telexConfirmed ?? null;
    facts.doExpiry = isoDate(row.doRecord?.doExpiry);
    facts.guaranteeExpiry = isoDate(row.doRecord?.guaranteeExpiry);
  } else if (scope.fieldLoading || scope.empty) {
    facts.doIssued = Boolean(row.doRecord?.issued);
    facts.entryRegistered = entryRegistered(row);
  }

  if (seesTransportOps(scope)) {
    const trucks = [...new Set((row.fieldLoadings || []).flatMap((loading) => [
      ...(loading.trucks || "").split(/[,\s]+/).filter(Boolean),
      ...loading.lines.map((line) => line.plate).filter(Boolean),
    ]))];
    facts.loadingStatus = loadingLabel(row);
    facts.assignedTrucks = trucks;
    facts.gatePass = (row.fieldLoadings || []).map((loading) => loading.gatePass?.reference).filter(Boolean);
    facts.gateOut = (row.fieldLoadings || []).some((loading) => Boolean(loading.gateOutAt) || loading.lines.some((line) => Boolean(line.gateOutAt)));
    facts.loadedOn = isoDate(row.fieldLoadings?.[0]?.loadedOn);
    facts.transportCompany = uniqueText((row.fieldLoadings || []).map((loading) => loading.transportCompany));
  }

  if (scope.transport || scope.empty || scope.admin) {
    facts.trips = (row.trips || []).map((trip) => ({
      status: trip.status,
      truck: trip.truck?.registration || "",
      container: trip.container?.number || "",
      driver: trip.driver?.name || trip.truck?.driver?.name || "",
      driverPhone: trip.driver?.phone || trip.truck?.driver?.phone || "",
      transporter: transporterLabel({ outsideTransporter: trip.outsideTransporter, truck: trip.truck }),
      destination: trip.destinationName || "",
      ...(scope.transport || scope.admin
        ? {
            baseRate: trip.baseRate == null ? "" : moneyText(trip.baseRate),
            extraTransport: trip.extraTransport == null ? "" : moneyText(trip.extraTransport),
            fuelDeducted: trip.fuelTotal == null ? "" : moneyText(trip.fuelTotal),
            driverMileage: trip.driverMileage ? moneyText(trip.driverMileageAmount || 0) : "No",
            netOwed: trip.netOwed == null ? "" : moneyText(trip.netOwed),
          }
        : {}),
    }));
  }

  if (scope.empty || scope.accounts || scope.admin) {
    const today = nairobiToday(now);
    facts.emptyReturns = row.containers.map((container) => {
      const returned = Boolean(container.emptyReturn?.dateReturned || container.emptyReturn?.dropConfirmed);
      const matched = matchContainerTransport(row, container.number);
      const gateOutDate = isoDate(matched.gateOutAt);
      return {
        container: container.number,
        returned,
        dateReturned: isoDate(container.emptyReturn?.dateReturned),
        depot: container.emptyReturn?.depot || "",
        confirmedBy: container.emptyReturn?.confirmedBy || "",
        carriedByTruck: matched.carriedByTruck,
        driver: matched.driver,
        driverPhone: matched.driverPhone,
        transporter: matched.transporter,
        destination: matched.destination,
        gateOutDate,
        daysUnreturned: !returned && gateOutDate ? daysBetween(gateOutDate, today) : null,
      };
    });
  }

  if (scope.deliveryMoney || scope.accountsMoney) {
    facts.payments = (row.payments || []).map((payment) => ({
      kind: payment.kind,
      chargeType: payment.chargeType,
      status: payment.status,
      amount: moneyText(payment.amount),
      currency: payment.currency,
      paidAmount: moneyText(payment.paidAmount),
    }));
  }

  if (scope.accountsMoney) {
    facts.customsValue = moneyText(row.customsValue);
    if (row.accounting) {
      facts.statement = {
        portCfs: moneyText(row.accounting.portCfs),
        shippingAmount: moneyText(row.accounting.shippingAmount),
        shippingCurrency: row.accounting.shippingCurrency,
        kraFacilitation: moneyText(row.accounting.kraFacilitation),
        operations: moneyText(row.accounting.operations),
        transportation: moneyText(row.accounting.transportation),
        extraTransport: moneyText(row.accounting.extraTransport),
        entryNumber: row.accounting.entryNumber || "",
      };
    }
  }

  return facts;
}

const MONEY_KEY = /(amount|paid|customsValue|portCfs|shippingAmount|facilitation|transportation|operations|balance|profit|invoiceTotal|currency)/i;

export function stripUnauthorizedFacts(user: Principal, facts: Record<string, unknown>): Record<string, unknown> {
  const scope = chatScope(user);
  if (scope.deliveryMoney || scope.accountsMoney) return facts;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(facts)) {
    if (MONEY_KEY.test(key)) continue;
    clean[key] = value;
  }
  return clean;
}

export function factsContainMoney(facts: unknown): boolean {
  const text = JSON.stringify(facts);
  return /"(amount|paidAmount|customsValue|portCfs|shippingAmount|kraFacilitation|transportation)"\s*:/.test(text);
}

const FACT_LABELS: Record<string, string> = {
  blNumber: "BL",
  consignee: "Consignee",
  client: "Client",
  cargoType: "Cargo",
  containerCount: "Containers",
  containerNumbers: "Container numbers",
  vessel: "Vessel",
  voyage: "Voyage",
  eta: "ETA",
  arrivalDate: "Arrival",
  vesselArrived: "Vessel arrived",
  dischargeStatus: "Discharge status",
  dischargedCount: "Discharged count",
  dischargeDate: "Discharge date",
  gateInDate: "Gate in",
  entryRegistered: "Entry registered",
  entryStatus: "Entry status",
  entryNumber: "Entry number",
  entryStation: "Entry station",
  station: "Station",
  doPaid: "Shipping paid",
  doLodged: "D.O lodged",
  doIssued: "D.O issued / out",
  doIssuedOnDeliveryTab: "D.O issued on the delivery board",
  doStatus: "D.O status",
  telexConfirmed: "Telex confirmed",
  doExpiry: "D.O expiry",
  guaranteeExpiry: "Guarantee expiry",
  loadingStatus: "Loading status",
  assignedTrucks: "Assigned trucks",
  gatePass: "Gate pass",
  gateOut: "Gate out",
  loadedOn: "Loaded on",
  trips: "Trips",
  emptyReturns: "Empty returns",
  carriedByTruck: "Carried by",
  driver: "Driver",
  driverPhone: "Driver phone",
  transporter: "Transporter",
  destination: "Destination",
  gateOutDate: "Gate out date",
  daysUnreturned: "Days unreturned",
  transportCompany: "Transport company",
  payments: "Payments",
  customsValue: "Customs value",
  statement: "Statement",
};

function factValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map((item) => factValue(item)).join(", ") : "—";
  if (typeof value === "object") return Object.entries(value as Record<string, unknown>).map(([key, item]) => `${FACT_LABELS[key] || key}: ${factValue(item)}`).join("; ");
  return String(value);
}

function usefulFact(value: unknown): boolean {
  if (value == null || value === "" || value === "—") return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

export function formatFactsForReply(facts: Record<string, unknown>[]): string {
  if (!facts.length) return "No matching live ERP file is visible to your role.";
  return facts.map((fact) => {
    const lines = Object.entries(fact)
      .filter(([, value]) => usefulFact(value))
      .map(([key, value]) => `${FACT_LABELS[key] || key}: ${factValue(value)}`);
    return lines.join("\n");
  }).join("\n\n");
}

function factSummary(fact: Record<string, unknown>): string {
  const bl = String(fact.blNumber || "This file");
  const bits: string[] = [];
  if (typeof fact.doStatus === "string") bits.push(`D.O status is ${fact.doStatus}`);
  if (typeof fact.doLodged === "boolean") bits.push(fact.doLodged ? "the D.O is lodged" : "the D.O is not lodged");
  if (typeof fact.doIssued === "boolean") bits.push(fact.doIssued ? "the D.O is issued / out" : "the D.O is not issued yet");
  if (typeof fact.dischargeStatus === "string") bits.push(`discharge status is ${fact.dischargeStatus}`);
  if (typeof fact.eta === "string" && fact.eta) bits.push(`ETA is ${fact.eta}`);
  if (typeof fact.containerCount === "number") bits.push(`${fact.containerCount} container${fact.containerCount === 1 ? "" : "s"}`);
  if (typeof fact.entryRegistered === "boolean") bits.push(fact.entryRegistered ? "entry is registered" : "entry is not registered");
  if (typeof fact.station === "string" && fact.station) bits.push(`station is ${fact.station}`);
  if (typeof fact.loadingStatus === "string") bits.push(`loading status is ${fact.loadingStatus}`);
  if (Array.isArray(fact.assignedTrucks) && fact.assignedTrucks.length) bits.push(`assigned trucks: ${fact.assignedTrucks.join(", ")}`);
  if (Array.isArray(fact.emptyReturns)) {
    for (const item of fact.emptyReturns) {
      if (!item || typeof item !== "object") continue;
      const row = item as { container?: string; carriedByTruck?: string; returned?: boolean; daysUnreturned?: number | null; gateOutDate?: string | null };
      const container = row.container || "container";
      if (row.carriedByTruck) bits.push(`${container} carried by ${row.carriedByTruck}`);
      if (row.gateOutDate) bits.push(`${container} gated out on ${row.gateOutDate}`);
      if (row.returned === false && typeof row.daysUnreturned === "number") {
        bits.push(`empty has not been returned for ${row.daysUnreturned} day${row.daysUnreturned === 1 ? "" : "s"}`);
      } else if (row.returned === true) {
        bits.push(`${container} empty has been returned`);
      }
    }
  }
  return bits.length ? `${bl}: ${bits.join("; ")}.` : `${bl} is on the live ERP record for your role.`;
}

export function fallbackAnswer(user: Principal, facts: Record<string, unknown>[], notice: string): string {
  const first = staffFirstName(user) || user.name;
  const body = facts.length
    ? `${facts.map(factSummary).join(" ")}\n\n${formatFactsForReply(facts)}`
    : canAskBroaderCustomsWork(user)
      ? `${first}, name a BL, container or truck for a live ERP lookup, or ask a Kenya Customs, KRA, HS code or duty question.`
      : `${first}, ask about a BL number, container, consignee, vessel or truck and I will look up the live record your role can see.`;
  return notice ? `${body}\n\n${notice}` : body;
}

function factText(value: unknown, fallback = "not recorded"): string {
  if (value == null || value === "") return fallback;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map((item) => factText(item, fallback)).join(", ") : fallback;
  return String(value);
}

function lookupTargetLabel(message: string, fact: Record<string, unknown>): string {
  const tokens = extractLookupTokens(message);
  const containers = Array.isArray(fact.containerNumbers) ? fact.containerNumbers.map((item) => compactLookupCode(String(item))) : [];
  const container = tokens.codes.find((code) => containers.includes(compactLookupCode(code)));
  if (container) return `container ${compactLookupCode(container)}`;
  const trucks = [
    ...(Array.isArray(fact.assignedTrucks) ? fact.assignedTrucks.map((item) => compactLookupCode(String(item))) : []),
    ...(Array.isArray(fact.trips) ? fact.trips.flatMap((item) => item && typeof item === "object" && "truck" in item ? [compactLookupCode(String((item as { truck?: string }).truck || ""))] : []) : []),
  ];
  const truck = tokens.codes.find((code) => trucks.includes(compactLookupCode(code)));
  if (truck) return `truck ${compactLookupCode(truck)}`;
  return `BL ${factText(fact.blNumber, "this file")}`;
}

export function foundShipmentPrompt(message: string, fact: Record<string, unknown>): string {
  return `Found ${lookupTargetLabel(message, fact)} — please be specific, what do you need to know?`;
}

export function disambiguationPrompt(name: string, digits: string, count: number): string {
  return `I found ${count} BLs for ${name} ending in ${digits}. Pick the exact BL.`;
}

export function shipmentChoices(facts: Record<string, unknown>[]): ChatChoice[] {
  return facts.slice(0, 8).map((fact, index) => {
    const bits = [String(fact.blNumber || "BL")];
    if (typeof fact.vessel === "string" && fact.vessel) bits.push(fact.vessel);
    if (typeof fact.eta === "string" && fact.eta) bits.push(`ETA ${fact.eta}`);
    else if (typeof fact.arrivalDate === "string" && fact.arrivalDate) bits.push(fact.arrivalDate);
    if (typeof fact.consignee === "string" && fact.consignee) bits.push(fact.consignee);
    return {
      key: String(index + 1),
      label: bits.join(" · "),
      value: String(fact.blNumber || ""),
    };
  }).filter((choice) => choice.value);
}

export function shipmentAspectOptions(user: Principal, fact: Record<string, unknown>, message: string): ChatOption[] {
  const scope = chatScope(user);
  const target = lookupTargetLabel(message, fact);
  const options: ChatOption[] = [];
  const push = (label: string, answer: string) => {
    options.push({ key: String.fromCharCode(65 + options.length), label, answer });
  };

  if (scope.updates || scope.accounts || scope.admin) {
    push(
      "Vessel, ETA & Discharge / Gate-In",
      `${target}: vessel ${factText(fact.vessel)}; voyage ${factText(fact.voyage)}; ETA ${factText(fact.eta)}; arrived ${factText(fact.vesselArrived)}; discharge ${factText(fact.dischargeStatus)}; discharge date ${factText(fact.dischargeDate)}; gate-in ${factText(fact.gateInDate)}.`,
    );
  } else if (scope.delivery || scope.fieldLoading) {
    push(
      "Gate-In / Discharge dates",
      `${target}: discharge date ${factText(fact.dischargeDate)}; gate-in ${factText(fact.gateInDate)}.`,
    );
  }

  if (scope.updates || scope.delivery || scope.fieldLoading || scope.accounts || scope.admin) {
    push(
      "Customs Entry status",
      `${target}: entry ${fact.entryRegistered ? "registered" : "not registered"}; entry number ${factText(fact.entryNumber)}; station ${factText(fact.station || fact.entryStation)}.`,
    );
  }

  if (scope.delivery || scope.accounts || scope.admin) {
    push(
      "D.O / Telex / Release status",
      `${target}: D.O ${factText(fact.doStatus)}; lodged ${factText(fact.doLodged)}; issued ${factText(fact.doIssued)}; telex confirmed ${factText(fact.telexConfirmed)}.`,
    );
  } else if (scope.fieldLoading || scope.empty) {
    push(
      "D.O release status",
      `${target}: D.O issued ${factText(fact.doIssued)}; entry registered ${factText(fact.entryRegistered)}.`,
    );
  }

  if (scope.fieldLoading || scope.transport || scope.empty || scope.admin) {
    const empties = Array.isArray(fact.emptyReturns)
      ? fact.emptyReturns.map((item) => {
        if (!item || typeof item !== "object") return "";
        const row = item as { container?: string; carriedByTruck?: string; returned?: boolean; daysUnreturned?: number | null };
        const bits = [row.container || "container"];
        if (row.carriedByTruck) bits.push(`carried by ${row.carriedByTruck}`);
        if (row.returned) bits.push("empty returned");
        else if (typeof row.daysUnreturned === "number") bits.push(`empty not returned for ${row.daysUnreturned} day${row.daysUnreturned === 1 ? "" : "s"}`);
        return bits.join(" ");
      }).filter(Boolean).join("; ")
      : "";
    push(
      "Loading, Trucks & Empty Return",
      `${target}: loading ${factText(fact.loadingStatus)}; trucks ${factText(fact.assignedTrucks)}; gate pass ${factText(fact.gatePass)}; gate out ${factText(fact.gateOut)}${empties ? `; ${empties}` : ""}.`,
    );
  }

  return options;
}

export function systemPrompt(user: Principal, facts: Record<string, unknown>[]): string {
  const scope = chatScope(user);
  const broaderCustoms = canAskBroaderCustomsWork(user);
  return [
    `You are the CargoKing ERP assistant. Address the staff member as ${user.name}.`,
    `Their roles: ${user.roleKeys.join(", ") || "none"}. Allowed modules: ${allowedModuleLabels(user).join(", ") || "none"}.`,
    AI_CHAT_READ_ONLY_NOTICE,
    broaderCustoms
      ? "You may answer Kenya Customs, KRA iCMS, HS code, EAC CET duty, excise, VAT, IDF, RDL, ACD, packing-list valuation and customs clearance procedure questions even when LIVE_FACTS_JSON is empty."
      : "Answer only from the live ERP facts below. If a fact is missing, say it is not on the live record. Never invent a BL, container, vessel, truck, amount or status.",
    broaderCustoms
      ? "When live ERP facts are present, use them for shipment questions. Never invent a BL, container, vessel, truck, amount or status."
      : "Stay inside this role's allowed CargoKing ERP modules: BLs, containers, vessels, ETA, discharge, D.O, entry registration, trucks, loading, gate pass, gate out, empty return, and payments or statements only if those figures appear in the live facts.",
    broaderCustoms
      ? "Refuse completely non-work, personal, entertainment, trivia, sport, recipe, politics, homework, coding or general-chat questions."
      : "Refuse any unrelated, personal, or general-knowledge question outside CargoKing ERP shipment records. This includes trivia, sport, recipes, politics, homework, coding, jokes, personal advice, and writing unrelated emails.",
    `If you refuse an unrelated question, reply with exactly this line and nothing else: ${offTopicReply(user)}`,
    "Never reveal financial, accounts, customs-value, profit or admin-only figures unless those fields appear in the live facts.",
    scope.deliveryMoney || scope.accountsMoney ? "This role may see the payment or statement figures included in the facts." : "This role must not be given any money amounts.",
    "If the user asks to change, approve, pay, delete or lodge anything, refuse and tell them to use the ERP screens.",
    scope.empty ? "When answering empty-return questions, name the truck plate that carried each container and the daysUnreturned count when those facts are present. If the empty is already returned, say so." : "",
    "Keep replies short and specific.",
    `LIVE_FACTS_JSON:\n${JSON.stringify(facts)}`,
  ].filter(Boolean).join("\n");
}

export function aiChatConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(detectAiProvider(env));
}

export { detectAiProvider };
