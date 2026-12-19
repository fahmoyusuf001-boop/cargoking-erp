import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { saveCustomsJob } from "@/server/customs";
import { OfficeError } from "@/server/office-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const body = await req.json() as { id?: string; kind?: string; clientKey?: string; consignee?: string; blNumber?: string; payload?: unknown };
  try {
    const saved = await saveCustomsJob(user, { id: body.id, kind: body.kind || "DUTY", clientKey: body.clientKey || "", consignee: body.consignee || "", blNumber: body.blNumber || "", payload: body.payload });
    return NextResponse.json({ id: saved.id });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
