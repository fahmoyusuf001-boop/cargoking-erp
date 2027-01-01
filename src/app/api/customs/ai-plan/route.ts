import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { planPackingList } from "@/lib/duty/ai-plan";
import type { PackingPlanInput } from "@/lib/duty/packing-plan";
import { DEFAULT_DUTY_PARAMS } from "@/lib/duty/engine";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });

  const body = await req.json() as {
    instructions?: unknown;
    fx?: unknown;
    freight?: unknown;
    vat?: unknown;
    idf?: unknown;
    globalSpec?: unknown;
    mss?: unknown;
    lines?: PackingPlanInput[];
  };
  if (!Array.isArray(body.lines) || !body.lines.length) return NextResponse.json({ error: "Upload a packing list before applying instructions" }, { status: 400 });
  if (body.freight == null || body.freight === "") return NextResponse.json({ error: "Enter the freight before calculating packing-list taxes." }, { status: 400 });
  const instructions = String(body.instructions || "").trim();
  if (!instructions) return NextResponse.json({ error: "Type an instruction in English or Swahili" }, { status: 400 });

  const result = await planPackingList({
    instructions,
    params: {
      ...DEFAULT_DUTY_PARAMS,
      fx: Number(body.fx) || DEFAULT_DUTY_PARAMS.fx,
      freight: Number(body.freight) || 0,
      vat: body.vat == null || body.vat === "" ? DEFAULT_DUTY_PARAMS.vat : Number(body.vat),
      idf: body.idf == null || body.idf === "" ? DEFAULT_DUTY_PARAMS.idf : Number(body.idf),
      globalSpec: body.globalSpec == null || body.globalSpec === "" ? DEFAULT_DUTY_PARAMS.globalSpec : Number(body.globalSpec),
      mss: body.mss == null || body.mss === "" ? DEFAULT_DUTY_PARAMS.mss : Number(body.mss),
    },
    lines: body.lines,
  });

  return NextResponse.json({
    saved: false,
    source: result.source,
    notice: result.notice,
    summary: result.summary,
    decisions: result.decisions,
    provider: result.provider,
    lines: result.lines,
    included: result.included,
    full: result.full,
    selected: result.selected,
    savedKes: result.savedKes,
    savedPct: result.savedPct,
    kept: result.kept,
    leftOut: result.leftOut,
    params: result.params,
  });
}
