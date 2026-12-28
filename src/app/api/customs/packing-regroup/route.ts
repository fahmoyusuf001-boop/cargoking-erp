import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { gridsFromUpload, regroupPackingList, type SheetGrid } from "@/lib/duty/packing-regroup";
import { previousHintsForLines } from "@/server/packing-previous";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });

  try {
    const type = req.headers.get("content-type") || "";
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ error: "Choose a packing list Excel file" }, { status: 400 });
      const uploaded = await gridsFromUpload(file);
      const draft = await regroupPackingList({ sheets: uploaded.sheets, file: uploaded.file });
      const previousValues = await previousHintsForLines(draft.lines);
      const result = previousValues.length ? await regroupPackingList({ sheets: uploaded.sheets, file: uploaded.file, previousValues }) : draft;
      return NextResponse.json({ saved: false, ...result });
    }

    const body = await req.json() as { file?: string; sheets?: SheetGrid[] };
    if (!Array.isArray(body.sheets) || !body.sheets.length) return NextResponse.json({ error: "No packing-list sheet was sent" }, { status: 400 });
    const draft = await regroupPackingList({ sheets: body.sheets, file: body.file || "packing-list.xlsx" });
    const previousValues = await previousHintsForLines(draft.lines);
    const result = previousValues.length ? await regroupPackingList({ sheets: body.sheets, file: body.file || "packing-list.xlsx", previousValues }) : draft;
    return NextResponse.json({ saved: false, ...result });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not regroup this packing list" }, { status: 400 });
  }
}
