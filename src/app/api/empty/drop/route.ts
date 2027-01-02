import { relativeLocation } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { NextResponse } from "next/server";
import { OfficeError } from "@/server/office-store";
import { saveEmptyDrop } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const form = await req.formData();
  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const back = `/empty/${fields.blId || ""}`;
  try {
    await saveEmptyDrop(user, fields);
  } catch (error) {
    if (error instanceof OfficeError) {
      return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(back, { key: "error", value: error.message }) } });
    }
    throw error;
  }
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(back, { key: "ok", value: "Empty return saved" }) } });
}
