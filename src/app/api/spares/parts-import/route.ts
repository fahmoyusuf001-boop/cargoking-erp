import { NextResponse } from "next/server";
import { canProposeSparePrice } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { importSpareParts, previewSparePartImport, spareImportTemplate } from "@/server/spares-import";
import { guardFormPost } from "@/server/form-submit-guard";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canProposeSparePrice(user)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const url = new URL(req.url);
  if (url.searchParams.get("template") === "1") {
    const file = await spareImportTemplate();
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": "attachment; filename=\"AYG-AUTO-SPARES-parts-import.xlsx\"",
      },
    });
  }
  return NextResponse.json({ error: "Unknown request" }, { status: 400 });
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canProposeSparePrice(user)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new OfficeError("Choose an Excel file");
    if (file.size > 2_000_000) throw new OfficeError("Excel file must be under 2 MB");
    const buffer = Buffer.from(await file.arrayBuffer());
    const amountMode = String(form.get("amountMode") || "COST");
    const mode = String(form.get("mode") || "preview");
    if (mode === "import") {
      const result = await importSpareParts(user, buffer, amountMode);
      return NextResponse.json(result);
    }
    const preview = await previewSparePartImport(user, buffer, amountMode);
    return NextResponse.json(preview);
  } catch (error) {
    const message = error instanceof OfficeError ? error.message : "Could not read that Excel file. Save it as .xlsx and try again.";
    const status = error instanceof OfficeError ? error.status : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
