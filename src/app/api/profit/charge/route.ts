import { NextResponse } from "next/server";
import { relativeLocation } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { saveProfitCharge } from "@/server/profit-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const form = await req.formData();
  const back = String(form.get("back") || "/profit");
  const safeBack = back.startsWith("/profit") ? back : "/profit";
  try {
    await saveProfitCharge(user, String(form.get("blId") || ""), String(form.get("amountKsh") || ""), String(form.get("invoiceRef") || ""), form.get("file") instanceof File ? (form.get("file") as File) : null);
    return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(safeBack, { key: "ok", value: "Amount charged saved" }) } });
  } catch (error) {
    if (error instanceof OfficeError) {
      if ((req.headers.get("accept") || "").includes("application/json")) return NextResponse.json({ error: error.message }, { status: error.status });
      return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(safeBack, { key: "error", value: error.message }) } });
    }
    const message = error instanceof Error ? error.message : "Could not save";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
