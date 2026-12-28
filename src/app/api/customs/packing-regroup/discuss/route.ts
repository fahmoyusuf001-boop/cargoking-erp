import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { discussRegroup, type ChatTurn, type RegroupLine, type SheetSummary } from "@/lib/duty/packing-regroup";
import { previousHintsForLines } from "@/server/packing-previous";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });

  const body = await req.json() as {
    message?: unknown;
    lines?: RegroupLine[];
    sheets?: SheetSummary[];
    history?: ChatTurn[];
    file?: string;
  };
  const message = String(body.message || "").trim();
  if (!message) return NextResponse.json({ error: "Type a question or instruction for the packing list" }, { status: 400 });
  if (!Array.isArray(body.lines) || !body.lines.length) return NextResponse.json({ error: "Regroup the packing list before discussing it" }, { status: 400 });

  const result = await discussRegroup({
    message,
    lines: body.lines,
    sheets: body.sheets,
    history: Array.isArray(body.history) ? body.history : [],
    file: body.file,
    previousValues: await previousHintsForLines(body.lines),
  });
  return NextResponse.json({ saved: false, ...result });
}
