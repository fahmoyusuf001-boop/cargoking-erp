import { relativeLocation } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { NextResponse } from "next/server";
import { OfficeError } from "@/server/office-store";
import { decideRecordDeletion } from "@/server/record-delete";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const form = await req.formData();
  const decision = String(form.get("decision") || "");
  try {
    await decideRecordDeletion(user, String(form.get("requestId") || ""), decision, String(form.get("reason") || ""));
  } catch (error) {
    if (error instanceof OfficeError) {
      return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin/deleted", { key: "error", value: error.message }) } });
    }
    throw error;
  }
  const message = decision === "approve" ? "Delete approved" : "Delete request rejected";
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin/deleted", { key: "ok", value: message }) } });
}
