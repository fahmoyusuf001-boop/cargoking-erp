import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Principal } from "@/lib/permissions";
import { officeAccessWhere } from "@/server/client-access";
import {
  AI_CHAT_CUSTOMS_NO_KEY_NOTICE,
  AI_CHAT_LIMIT_SETTING_KEY,
  AI_CHAT_NO_KEY_NOTICE,
  canAskBroaderCustomsWork,
  canUseAiChat,
  classifyAssistantQuestion,
  codeLookupVariants,
  compactLookupCode,
  courtesyReply,
  dailyLimitFrom,
  detectAiProvider,
  disambiguationPrompt,
  extractLookupTokens,
  fallbackAnswer,
  foundShipmentPrompt,
  greetingFor,
  hasCustomsWorkContext,
  helpReply,
  isBroadShipmentQuery,
  limitReachedMessage,
  nairobiDayKey,
  nextNairobiMidnightIso,
  notFoundReply,
  offTopicReply,
  parseShipmentShorthand,
  projectShipmentFacts,
  remainingMessages,
  shipmentAspectOptions,
  shipmentChoices,
  starterQuestions,
  stripUnauthorizedFacts,
  systemPrompt,
  chatScope,
  type ChatTurn,
  type LiveShipmentRecord,
} from "@/lib/ai-chat";

function chatSeesMoney(user: Principal): boolean {
  const scope = chatScope(user);
  return scope.deliveryMoney || scope.accountsMoney;
}

const FILE_INCLUDE = {
  consignee: { select: { name: true } },
  client: { select: { name: true } },
  containers: {
    select: {
      number: true,
      size: true,
      dischargeDate: true,
      gatedInDate: true,
      emptyReturn: { select: { dateReturned: true, confirmedBy: true, depot: true, dropConfirmed: true } },
    },
  },
  doRecord: true,
  fieldLoadings: {
    select: {
      loadedOn: true,
      trucks: true,
      transportCompany: true,
      gateOutAt: true,
      gatePass: { select: { reference: true, location: true } },
      lines: {
        select: {
          containerNumber: true,
          plate: true,
          ownerName: true,
          gateOutAt: true,
          truck: {
            select: {
              registration: true,
              transporterName: true,
              ownerName: true,
              ownerCompany: true,
              driver: { select: { name: true, phone: true } },
            },
          },
        },
      },
    },
  },
  trips: {
    where: { deletedAt: null },
    select: {
      status: true,
      destinationName: true,
      outsideTransporter: true,
      baseRate: true,
      extraTransport: true,
      fuelTotal: true,
      driverMileage: true,
      driverMileageAmount: true,
      netOwed: true,
      container: { select: { number: true } },
      driver: { select: { name: true, phone: true } },
      truck: {
        select: {
          registration: true,
          transporterName: true,
          ownerName: true,
          ownerCompany: true,
          driver: { select: { name: true, phone: true } },
        },
      },
    },
  },
} satisfies Prisma.BillOfLadingInclude;

export async function ensureAiChatUsageTable() {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "AiChatUsage" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "day" TEXT NOT NULL,
      "count" INTEGER NOT NULL DEFAULT 0,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "AiChatUsage_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "AiChatUsage_userId_day_key" ON "AiChatUsage"("userId", "day")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "AiChatUsage_day_idx" ON "AiChatUsage"("day")`);
}

export async function readDailyLimit(): Promise<number> {
  const row = await prisma.setting.findUnique({ where: { key: AI_CHAT_LIMIT_SETTING_KEY } });
  return dailyLimitFrom(row?.value);
}

export async function saveDailyLimit(limit: number) {
  await prisma.setting.upsert({
    where: { key: AI_CHAT_LIMIT_SETTING_KEY },
    create: { key: AI_CHAT_LIMIT_SETTING_KEY, value: limit },
    update: { value: limit },
  });
}

export async function usageFor(userId: string, now = new Date()) {
  await ensureAiChatUsageTable();
  const day = nairobiDayKey(now);
  const limit = await readDailyLimit();
  const row = await prisma.aiChatUsage.findUnique({ where: { userId_day: { userId, day } } });
  const used = row?.count ?? 0;
  return { day, limit, used, remaining: remainingMessages(used, limit), resetAt: nextNairobiMidnightIso(now) };
}

export async function consumeDailyMessage(userId: string, now = new Date()) {
  const snapshot = await usageFor(userId, now);
  if (snapshot.remaining <= 0) return { ...snapshot, allowed: false as const };
  const row = await prisma.aiChatUsage.upsert({
    where: { userId_day: { userId, day: snapshot.day } },
    create: { userId, day: snapshot.day, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (row.count > snapshot.limit) {
    await prisma.aiChatUsage.update({
      where: { userId_day: { userId, day: snapshot.day } },
      data: { count: snapshot.limit },
    });
    return { ...snapshot, used: snapshot.limit, remaining: 0, allowed: false as const };
  }
  return {
    day: snapshot.day,
    limit: snapshot.limit,
    used: row.count,
    remaining: remainingMessages(row.count, snapshot.limit),
    resetAt: snapshot.resetAt,
    allowed: true as const,
  };
}

function searchWhere(tokens: { codes: string[]; names: string[] }): Prisma.BillOfLadingWhereInput | null {
  const ors: Prisma.BillOfLadingWhereInput[] = [];
  for (const code of tokens.codes) {
    for (const variant of codeLookupVariants(code)) {
      ors.push({ blNumber: { contains: variant, mode: "insensitive" } });
      ors.push({ containers: { some: { number: { contains: variant, mode: "insensitive" } } } });
      ors.push({ fieldLoadings: { some: { OR: [{ trucks: { contains: variant, mode: "insensitive" } }, { lines: { some: { plate: { contains: variant, mode: "insensitive" } } } }] } } });
      ors.push({ trips: { some: { deletedAt: null, truck: { registration: { contains: variant, mode: "insensitive" } } } } });
    }
    const compact = compactLookupCode(code);
    const tail = compact.match(/(\d{4,})$/)?.[1] || compact.slice(-4);
    if (tail.length >= 4) {
      ors.push({ blNumber: { endsWith: tail, mode: "insensitive" } });
      ors.push({ containers: { some: { number: { endsWith: tail, mode: "insensitive" } } } });
    }
  }
  for (const name of tokens.names) {
    ors.push({ consignee: { name: { contains: name, mode: "insensitive" } } });
    ors.push({ client: { name: { contains: name, mode: "insensitive" } } });
    ors.push({ officeClient: { contains: name, mode: "insensitive" } });
    ors.push({ officeClientOther: { contains: name, mode: "insensitive" } });
    ors.push({ vessel: { contains: name, mode: "insensitive" } });
    ors.push({ blNumber: { contains: name, mode: "insensitive" } });
  }
  if (!ors.length) return null;
  return { OR: ors };
}

function shorthandWhere(name: string, digits: string): Prisma.BillOfLadingWhereInput {
  return {
    AND: [
      { blNumber: { endsWith: digits, mode: "insensitive" } },
      {
        OR: [
          { consignee: { name: { contains: name, mode: "insensitive" } } },
          { client: { name: { contains: name, mode: "insensitive" } } },
          { officeClient: { contains: name, mode: "insensitive" } },
          { officeClientOther: { contains: name, mode: "insensitive" } },
        ],
      },
    ],
  };
}

function rowMatchesCodes(row: LiveShipmentRecord, codes: string[]): boolean {
  if (!codes.length) return true;
  const haystacks = [
    compactLookupCode(row.blNumber),
    ...row.containers.map((container) => compactLookupCode(container.number)),
    ...(row.fieldLoadings || []).flatMap((loading) => [
      compactLookupCode(loading.trucks || ""),
      ...loading.lines.map((line) => compactLookupCode(line.plate || line.truck?.registration || "")),
    ]),
    ...(row.trips || []).map((trip) => compactLookupCode(trip.truck?.registration || "")),
  ].filter((item) => item.length >= 4);
  return codes.some((code) => {
    const needle = compactLookupCode(code);
    return needle.length >= 4 && haystacks.some((item) => item.includes(needle) || needle.includes(item) && item.length >= 6);
  });
}

async function findShipmentRows(user: Principal, where: Prisma.BillOfLadingWhereInput, take: number) {
  const access = await officeAccessWhere(user, "any");
  const money = chatSeesMoney(user);
  return prisma.billOfLading.findMany({
    where: { AND: [where, access] },
    include: {
      ...FILE_INCLUDE,
      ...(money ? {
        payments: { select: { kind: true, chargeType: true, amount: true, currency: true, status: true, paidAmount: true } },
        accounting: true,
      } : {}),
    },
    take,
    orderBy: { blNumber: "asc" },
  });
}

export async function lookupLiveFacts(user: Principal, message: string): Promise<Record<string, unknown>[]> {
  const tokens = extractLookupTokens(message);
  const shorthand = parseShipmentShorthand(message);
  const moneySafe = (rows: LiveShipmentRecord[]) => rows.map((row) => stripUnauthorizedFacts(user, projectShipmentFacts(user, row)));

  if (tokens.codes.length) {
    const where = searchWhere({ codes: tokens.codes, names: [] });
    if (where) {
      const rows = (await findShipmentRows(user, where, 8) as LiveShipmentRecord[]).filter((row) => rowMatchesCodes(row, tokens.codes));
      if (rows.length) return moneySafe(rows);
    }
  }

  if (shorthand) {
    const rows = await findShipmentRows(user, shorthandWhere(shorthand.name, shorthand.digits), 8) as LiveShipmentRecord[];
    if (rows.length) return moneySafe(rows);
  }

  const where = searchWhere(tokens);
  if (!where) return [];
  const rows = await findShipmentRows(user, where, 8) as LiveShipmentRecord[];
  const compactNames = tokens.names.map((name) => compactLookupCode(name)).filter((name) => name.length >= 8);
  const matched = compactNames.length
    ? rows.filter((row) => compactNames.some((name) => compactLookupCode(row.blNumber).includes(name) || name.includes(compactLookupCode(row.blNumber))))
    : rows;
  return moneySafe(matched.length ? matched : rows);
}

async function callChatProvider(messages: { role: "system" | "user" | "assistant"; content: string }[], fetchImpl: typeof fetch) {
  const provider = detectAiProvider();
  if (!provider) return null;
  if (provider.name === "anthropic") {
    const system = messages.find((item) => item.role === "system")?.content || "";
    const response = await fetchImpl(provider.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": provider.key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: provider.model,
        max_tokens: 700,
        system,
        messages: messages.filter((item) => item.role !== "system").map((item) => ({ role: item.role, content: item.content })),
      }),
    });
    if (!response.ok) throw new Error(`AI provider returned ${response.status}`);
    const body = await response.json() as { content?: { text?: string }[] };
    return body.content?.map((part) => part.text || "").join("\n").trim() || "";
  }
  const response = await fetchImpl(provider.url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${provider.key}` },
    body: JSON.stringify({ model: provider.model, temperature: 0, messages }),
  });
  if (!response.ok) throw new Error(`AI provider returned ${response.status}`);
  const body = await response.json() as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content?.trim() || "";
}

export async function chatStatus(user: Principal, now = new Date()) {
  const usage = await usageFor(user.id, now);
  return {
    greeting: greetingFor(user),
    starters: starterQuestions(user),
    remaining: usage.remaining,
    used: usage.used,
    limit: usage.limit,
    resetAt: usage.resetAt,
    configured: Boolean(detectAiProvider()),
    notice: detectAiProvider() ? "" : AI_CHAT_NO_KEY_NOTICE,
  };
}

export async function answerChat(input: {
  user: Principal;
  message: string;
  history?: ChatTurn[];
  now?: Date;
  fetchImpl?: typeof fetch;
}) {
  const now = input.now ?? new Date();
  if (!canUseAiChat(input.user)) {
    return { status: 403 as const, error: "The AI Assistant is for office staff dashboards." };
  }
  const message = input.message.trim().slice(0, 2000);
  if (!message) return { status: 400 as const, error: "Type a question first." };

  const intent = classifyAssistantQuestion(input.user, message);
  if (intent === "greeting") {
    const usage = await usageFor(input.user.id, now);
    return {
      status: 200 as const,
      reply: courtesyReply(input.user, message),
      remaining: usage.remaining,
      used: usage.used,
      limit: usage.limit,
      resetAt: usage.resetAt,
      limited: false as const,
      facts: [] as Record<string, unknown>[],
      source: "local" as const,
      calledProvider: false,
    };
  }

  const before = await usageFor(input.user.id, now);
  if (before.remaining <= 0) {
    return {
      status: 200 as const,
      reply: limitReachedMessage(before.limit),
      remaining: 0,
      used: before.used,
      limit: before.limit,
      resetAt: before.resetAt,
      limited: true,
      source: "limit" as const,
      calledProvider: false,
    };
  }

  const broaderCustoms = canAskBroaderCustomsWork(input.user);
  const needsLookup = intent === "erp" || intent === "customs-work";
  const facts = needsLookup ? await lookupLiveFacts(input.user, message) : [];
  const shorthand = parseShipmentShorthand(message);
  const consumed = await consumeDailyMessage(input.user.id, now);
  if (!consumed.allowed) {
    return {
      status: 200 as const,
      reply: limitReachedMessage(consumed.limit),
      remaining: 0,
      used: consumed.used,
      limit: consumed.limit,
      resetAt: consumed.resetAt,
      limited: true,
      source: "limit" as const,
      calledProvider: false,
    };
  }

  const usageReply = {
    remaining: consumed.remaining,
    used: consumed.used,
    limit: consumed.limit,
    resetAt: consumed.resetAt,
    limited: false as const,
    facts,
  };

  if (intent === "help") {
    return {
      status: 200 as const,
      reply: helpReply(input.user),
      ...usageReply,
      source: "local" as const,
      calledProvider: false,
    };
  }

  if (intent === "off-topic") {
    return {
      status: 200 as const,
      reply: offTopicReply(input.user),
      ...usageReply,
      source: "off-topic" as const,
      calledProvider: false,
    };
  }

  if (!broaderCustoms && facts.length === 0) {
    const unmatchedLookup = intent === "erp";
    return {
      status: 200 as const,
      reply: unmatchedLookup ? notFoundReply() : offTopicReply(input.user),
      ...usageReply,
      source: unmatchedLookup ? "not-found" as const : "off-topic" as const,
      calledProvider: false,
    };
  }

  if (broaderCustoms && facts.length === 0 && intent === "erp" && !hasCustomsWorkContext(message)) {
    return {
      status: 200 as const,
      reply: notFoundReply(),
      ...usageReply,
      source: "not-found" as const,
      calledProvider: false,
    };
  }

  if (facts.length > 1 && (shorthand || isBroadShipmentQuery(message))) {
    const choices = shipmentChoices(facts);
    return {
      status: 200 as const,
      reply: shorthand
        ? disambiguationPrompt(shorthand.name, shorthand.digits, facts.length)
        : `I found ${facts.length} matching BLs. Pick the exact BL.`,
      ...usageReply,
      choices,
      source: "choices" as const,
      calledProvider: false,
    };
  }

  if (facts.length === 1 && isBroadShipmentQuery(message)) {
    const options = shipmentAspectOptions(input.user, facts[0], message);
    if (options.length) {
      return {
        status: 200 as const,
        reply: foundShipmentPrompt(message, facts[0]),
        ...usageReply,
        options,
        source: "options" as const,
        calledProvider: false,
      };
    }
  }

  const history = (input.history || []).filter((turn) => turn.role === "user" || turn.role === "assistant").slice(-8);
  const provider = detectAiProvider();
  if (!provider) {
    const notice = facts.length || !broaderCustoms ? AI_CHAT_NO_KEY_NOTICE : AI_CHAT_CUSTOMS_NO_KEY_NOTICE;
    return {
      status: 200 as const,
      reply: fallbackAnswer(input.user, facts, notice),
      ...usageReply,
      source: "no-key" as const,
      calledProvider: false,
    };
  }

  try {
    const reply = await callChatProvider([
      { role: "system", content: systemPrompt(input.user, facts) },
      ...history.map((turn) => ({ role: turn.role, content: turn.content })),
      { role: "user", content: message },
    ], input.fetchImpl || fetch);
    return {
      status: 200 as const,
      reply: reply || fallbackAnswer(input.user, facts, "The AI reply was empty, so these are the live ERP facts for your role."),
      ...usageReply,
      source: "ai" as const,
      calledProvider: true,
    };
  } catch {
    return {
      status: 200 as const,
      reply: fallbackAnswer(input.user, facts, "The AI service could not be reached. These are the live ERP facts for your role."),
      ...usageReply,
      source: "fallback" as const,
      calledProvider: true,
    };
  }
}
