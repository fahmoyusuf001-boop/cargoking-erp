import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { applyPreviousHints, gridsFromUpload, regroupPackingList, type SheetGrid } from "@/lib/duty/packing-regroup";
import { previousHintsForLines } from "@/server/packing-previous";
import { guardFormPost } from "@/server/form-submit-guard";

async function regroupOnce(sheets: SheetGrid[], file: string) {
  const draft = await regroupPackingList({ sheets, file });
  const previousValues = await previousHintsForLines(draft.lines);
  return previousValues.length ? applyPreviousHints(draft, previousValues) : draft;
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });

  const started = Date.now();
  console.info("packing-regroup start");
  try {
    const type = req.headers.get("content-type") || "";
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ error: "Choose a packing list Excel file" }, { status: 400 });
      const uploaded = await gridsFromUpload(file);
      const result = await regroupOnce(uploaded.sheets, uploaded.file);
      console.info(`packing-regroup done ${Date.now() - started}ms file=${uploaded.file} source=${result.source} lines=${result.lines.length}`);
      return NextResponse.json({ saved: false, ...result });
    }

    const body = await req.json() as { file?: string; sheets?: SheetGrid[] };
    if (!Array.isArray(body.sheets) || !body.sheets.length) return NextResponse.json({ error: "No packing-list sheet was sent" }, { status: 400 });
    const result = await regroupOnce(body.sheets, body.file || "packing-list.xlsx");
    console.info(`packing-regroup done ${Date.now() - started}ms file=${body.file || "packing-list.xlsx"} source=${result.source} lines=${result.lines.length}`);
    return NextResponse.json({ saved: false, ...result });
  } catch (error) {
    console.error(`packing-regroup error ${Date.now() - started}ms`, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not regroup this packing list" }, { status: 400 });
  }
}
