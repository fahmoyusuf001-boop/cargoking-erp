import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { importPackingListUpload } from "@/lib/duty/packing-import";
import { calculatePackingPlan, type PackingPlanInput } from "@/lib/duty/packing-plan";
import { DEFAULT_DUTY_PARAMS } from "@/lib/duty/engine";
import { guardFormPost } from "@/server/form-submit-guard";

function paramsFrom(source: { fx?: unknown; freight?: unknown; vat?: unknown; idf?: unknown; globalSpec?: unknown; mss?: unknown }) {
  return {
    ...DEFAULT_DUTY_PARAMS,
    fx: Number(source.fx) || DEFAULT_DUTY_PARAMS.fx,
    freight: Number(source.freight) || 0,
    vat: source.vat == null || source.vat === "" ? DEFAULT_DUTY_PARAMS.vat : Number(source.vat),
    idf: source.idf == null || source.idf === "" ? DEFAULT_DUTY_PARAMS.idf : Number(source.idf),
    globalSpec: source.globalSpec == null || source.globalSpec === "" ? DEFAULT_DUTY_PARAMS.globalSpec : Number(source.globalSpec),
    mss: source.mss == null || source.mss === "" ? DEFAULT_DUTY_PARAMS.mss : Number(source.mss),
  };
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });

  const type = req.headers.get("content-type") || "";
  try {
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ error: "Choose a packing list" }, { status: 400 });
      const imported = await importPackingListUpload(file);
      const freightRaw = form.get("freight");
      if (freightRaw == null || String(freightRaw).trim() === "") {
        return NextResponse.json({ error: "Enter the freight before calculating packing-list taxes." }, { status: 400 });
      }
      const plan = calculatePackingPlan(paramsFrom({
        fx: form.get("fx"),
        freight: freightRaw,
        vat: form.get("vat"),
        idf: form.get("idf"),
        globalSpec: form.get("globalSpec") ?? form.get("global_spec"),
        mss: form.get("mss"),
      }), imported.lines);
      return NextResponse.json({ file: imported.file, notes: imported.notes, saved: false, ...plan });
    }

    const body = await req.json() as { fx?: unknown; freight?: unknown; vat?: unknown; idf?: unknown; globalSpec?: unknown; mss?: unknown; lines?: PackingPlanInput[]; included?: boolean[] };
    if (!Array.isArray(body.lines) || !body.lines.length) return NextResponse.json({ error: "No packing-list lines to calculate" }, { status: 400 });
    if (body.freight == null || body.freight === "") return NextResponse.json({ error: "Enter the freight before calculating packing-list taxes." }, { status: 400 });
    const plan = calculatePackingPlan(paramsFrom(body), body.lines, body.included);
    return NextResponse.json({ saved: false, ...plan });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not read this packing list" }, { status: 400 });
  }
}
