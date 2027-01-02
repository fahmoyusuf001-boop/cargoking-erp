import { createHash } from "crypto";
import { NextResponse } from "next/server";
import {
  FORM_SUBMIT_WINDOW_MS,
  FORM_TOKEN_FIELD,
  isSuccessfulFormReply,
  normalizeFormToken,
  payloadDedupeKey,
  tokenDedupeKey,
} from "@/lib/form-submit";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

type StoredReply = {
  httpStatus: number;
  location: string | null;
  contentType: string | null;
  bodyText: string | null;
  setCookie: string | null;
};

type GuardRow = StoredReply & {
  id: string;
  status: string;
  createdAt: Date;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function hashFormPayload(parts: string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

async function filePart(value: FormDataEntryValue): Promise<string> {
  if (typeof value === "string") return value;
  const bytes = Buffer.from(await value.arrayBuffer());
  return `file:${value.name}:${value.type}:${value.size}:${hashFormPayload([bytes.toString("base64")])}`;
}

export async function fingerprintFormRequest(req: Request): Promise<{ token: string; payloadHash: string }> {
  const headerToken = normalizeFormToken(req.headers.get("idempotency-key"));
  const type = req.headers.get("content-type") || "";
  const clone = req.clone();
  const parts = [`${req.method} ${new URL(req.url).pathname}`];
  let token = headerToken;
  try {
    if (type.includes("application/json")) {
      const text = await clone.text();
      parts.push(text);
      if (!token) {
        try {
          const body = JSON.parse(text) as Record<string, unknown>;
          token = normalizeFormToken(typeof body?.[FORM_TOKEN_FIELD] === "string" ? body[FORM_TOKEN_FIELD] : "");
        } catch {
          token = headerToken;
        }
      }
    } else if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded") || type.includes("form")) {
      const form = await clone.formData();
      if (!token) token = normalizeFormToken(String(form.get(FORM_TOKEN_FIELD) || ""));
      const entries: string[] = [];
      for (const [key, value] of form.entries()) {
        if (key === FORM_TOKEN_FIELD) continue;
        entries.push(`${key}=${await filePart(value)}`);
      }
      entries.sort();
      parts.push(...entries);
    } else {
      const text = await clone.text();
      if (text) parts.push(text);
    }
  } catch {
    parts.push("unreadable");
  }
  return { token, payloadHash: hashFormPayload(parts) };
}

function replyFromRow(row: StoredReply): NextResponse {
  const headers = new Headers();
  if (row.location) headers.set("Location", row.location);
  if (row.contentType) headers.set("Content-Type", row.contentType);
  const res = new NextResponse(row.bodyText, { status: row.httpStatus, headers });
  if (row.setCookie) {
    for (const cookie of row.setCookie.split("\n")) {
      if (cookie) res.headers.append("Set-Cookie", cookie);
    }
  }
  return res;
}

async function storeReply(res: Response): Promise<StoredReply> {
  const contentType = res.headers.get("content-type");
  const location = res.headers.get("location");
  const cookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  let bodyText: string | null = null;
  if (!location && contentType && /json|text|javascript/.test(contentType)) {
    bodyText = await res.clone().text();
  }
  return {
    httpStatus: res.status,
    location,
    contentType,
    bodyText,
    setCookie: cookies.length ? cookies.join("\n") : null,
  };
}

async function findByDedupe(dedupeKey: string): Promise<GuardRow | null> {
  return prisma.formSubmitGuard.findUnique({ where: { dedupeKey } }) as Promise<GuardRow | null>;
}

async function findRecentSuccess(userKey: string, payloadHash: string): Promise<GuardRow | null> {
  const since = new Date(Date.now() - FORM_SUBMIT_WINDOW_MS);
  return prisma.formSubmitGuard.findFirst({
    where: { userKey, payloadHash, status: "DONE", createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
  }) as Promise<GuardRow | null>;
}

async function waitForRow(dedupeKey: string): Promise<GuardRow | null> {
  for (let i = 0; i < 40; i += 1) {
    const row = await findByDedupe(dedupeKey);
    if (!row) return null;
    if (row.status !== "PENDING") return row;
    await sleep(50);
  }
  return findByDedupe(dedupeKey);
}

async function claim(dedupeKey: string, data: { token: string; userKey: string; payloadHash: string }): Promise<{ row: GuardRow; owned: boolean }> {
  try {
    const row = await prisma.formSubmitGuard.create({
      data: {
        dedupeKey,
        token: data.token || null,
        userKey: data.userKey,
        payloadHash: data.payloadHash,
        status: "PENDING",
      },
    });
    return { row: row as GuardRow, owned: true };
  } catch {
    const existing = await waitForRow(dedupeKey);
    if (existing) return { row: existing, owned: false };
    const row = await prisma.formSubmitGuard.create({
      data: {
        dedupeKey,
        token: data.token || null,
        userKey: data.userKey,
        payloadHash: data.payloadHash,
        status: "PENDING",
      },
    });
    return { row: row as GuardRow, owned: true };
  }
}

async function finish(id: string, reply: StoredReply, ok: boolean) {
  await prisma.formSubmitGuard.update({
    where: { id },
    data: {
      status: ok ? "DONE" : "FAILED",
      httpStatus: reply.httpStatus,
      location: reply.location,
      contentType: reply.contentType,
      bodyText: reply.bodyText,
      setCookie: reply.setCookie,
      finishedAt: new Date(),
    },
  });
}

async function releaseFailed(dedupeKey: string) {
  await prisma.formSubmitGuard.deleteMany({ where: { dedupeKey, status: { in: ["FAILED", "PENDING"] } } });
}

/**
 * One-time form token, plus a 10-second same-user same-payload fallback.
 * A repeat of a successful submit returns the first response and does not write again.
 */
export async function guardFormPost(req: Request, run: () => Promise<Response>): Promise<Response> {
  let claimedId = "";
  let claimedKey = "";
  let started = false;
  try {
    const user = await getCurrentUser();
    const userKey = user?.id || "anon";
    const { token, payloadHash } = await fingerprintFormRequest(req);
    const recent = await findRecentSuccess(userKey, payloadHash);
    if (recent?.httpStatus && isSuccessfulFormReply(recent.httpStatus, recent.location)) return replyFromRow(recent);

    const payloadKey = payloadDedupeKey(userKey, payloadHash);
    const keys = token ? [tokenDedupeKey(token), payloadKey] : [payloadKey];
    for (const key of keys) {
      const existing = await findByDedupe(key);
      if (existing?.status === "DONE" && existing.httpStatus && isSuccessfulFormReply(existing.httpStatus, existing.location)) {
        return replyFromRow(existing);
      }
      if (existing?.status === "PENDING") {
        const waited = await waitForRow(key);
        if (waited?.status === "DONE" && waited.httpStatus && isSuccessfulFormReply(waited.httpStatus, waited.location)) return replyFromRow(waited);
      }
      if (existing && existing.status !== "PENDING") await releaseFailed(key);
    }

    const claimed = await claim(payloadKey, { token, userKey, payloadHash });
    if (!claimed.owned) {
      if (claimed.row.status === "DONE" && claimed.row.httpStatus && isSuccessfulFormReply(claimed.row.httpStatus, claimed.row.location)) {
        return replyFromRow(claimed.row);
      }
      if (claimed.row.status === "PENDING") {
        const waited = await waitForRow(payloadKey);
        if (waited?.status === "DONE" && waited.httpStatus && isSuccessfulFormReply(waited.httpStatus, waited.location)) return replyFromRow(waited);
      }
      await releaseFailed(payloadKey);
      const retry = await claim(payloadKey, { token, userKey, payloadHash });
      if (!retry.owned && retry.row.status === "DONE" && retry.row.httpStatus && isSuccessfulFormReply(retry.row.httpStatus, retry.row.location)) {
        return replyFromRow(retry.row);
      }
      claimedId = retry.row.id;
      claimedKey = payloadKey;
    } else {
      claimedId = claimed.row.id;
      claimedKey = payloadKey;
    }
    if (token) {
      await prisma.formSubmitGuard.upsert({
        where: { dedupeKey: tokenDedupeKey(token) },
        create: {
          dedupeKey: tokenDedupeKey(token),
          token,
          userKey,
          payloadHash,
          status: "PENDING",
        },
        update: {},
      }).catch(() => undefined);
    }

    started = true;
    const res = await run();
    const reply = await storeReply(res);
    const ok = isSuccessfulFormReply(res.status, reply.location);
    if (claimedId) await finish(claimedId, reply, ok);
    if (token) {
      const tokenKey = tokenDedupeKey(token);
      if (ok) {
        await prisma.formSubmitGuard.updateMany({
          where: { dedupeKey: tokenKey },
          data: {
            status: "DONE",
            httpStatus: reply.httpStatus,
            location: reply.location,
            contentType: reply.contentType,
            bodyText: reply.bodyText,
            setCookie: reply.setCookie,
            finishedAt: new Date(),
          },
        }).catch(() => undefined);
      } else {
        await releaseFailed(tokenKey);
      }
    }
    if (!ok && claimedKey) await releaseFailed(claimedKey);
    void prisma.formSubmitGuard.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }).catch(() => undefined);
    return res;
  } catch (error) {
    if (started) throw error;
    console.error("form submit guard skipped", error instanceof Error ? error.message : error);
    if (claimedId) {
      await prisma.formSubmitGuard.update({ where: { id: claimedId }, data: { status: "FAILED", finishedAt: new Date() } }).catch(() => undefined);
    }
    return run();
  }
}
