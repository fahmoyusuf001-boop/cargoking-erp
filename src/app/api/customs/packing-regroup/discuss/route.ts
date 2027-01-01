import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { discussRegroup, type ChatTurn, type PendingFoldPlan, type RegroupLine, type SheetSummary } from "@/lib/duty/packing-regroup";
import type { InvoiceCurrencyInfo } from "@/lib/duty/invoice-currency";
import type { PreviousValueHint } from "@/lib/duty/packing-acd-rules";
import { previousHintsForLines } from "@/server/packing-previous";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });

  const body = await req.json() as {
    message?: unknown;
    lines?: RegroupLine[];
    originalLines?: RegroupLine[];
    sheets?: SheetSummary[];
    history?: ChatTurn[];
    file?: string;
    previousValues?: PreviousValueHint[];
    pendingRemoval?: string;
    pendingPlan?: PendingFoldPlan<RegroupLine> | null;
    currency?: InvoiceCurrencyInfo | null;
    sourcePerUsd?: number;
    kesPerUsd?: number;
  };
  const message = String(body.message || "").trim();
  if (!message) return NextResponse.json({ error: "Type a question or instruction for the packing list" }, { status: 400 });
  if (!Array.isArray(body.lines) || !body.lines.length) return NextResponse.json({ error: "Regroup the packing list before discussing it" }, { status: 400 });

  const started = Date.now();
  console.info("packing-regroup discuss start");
  const originalLines = Array.isArray(body.originalLines) && body.originalLines.length ? body.originalLines : body.lines;
  const previousValues = Array.isArray(body.previousValues)
    ? body.previousValues
    : await previousHintsForLines(originalLines);

  try {
    const result = await discussRegroup({
      message,
      lines: body.lines,
      originalLines,
      sheets: body.sheets,
      history: Array.isArray(body.history) ? body.history : [],
      file: body.file,
      previousValues,
      pendingRemoval: typeof body.pendingRemoval === "string" ? body.pendingRemoval : "",
      pendingPlan: body.pendingPlan || null,
      currency: body.currency || null,
      sourcePerUsd: Number(body.sourcePerUsd) || 0,
      kesPerUsd: Number(body.kesPerUsd) || 0,
    });
    console.info(`packing-regroup discuss done ${Date.now() - started}ms source=${result.source} changed=${result.changed}`);
    return NextResponse.json({
      saved: false,
      ...result,
      originalLines: result.originalLines,
      previousValues: result.previousValues,
      pendingRemoval: result.pendingRemoval,
      pendingPlan: result.pendingPlan,
      fallbackReason: result.fallbackReason,
    });
  } catch (error) {
    console.error(`packing-regroup discuss error ${Date.now() - started}ms`, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not discuss this packing list" }, { status: 400 });
  }
}
