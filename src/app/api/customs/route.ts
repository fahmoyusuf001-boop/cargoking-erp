import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { saveCustomsJob } from "@/server/customs";
import { OfficeError } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const body = await req.json() as { id?: string; kind?: string; clientKey?: string; consignee?: string; blNumber?: string; payload?: unknown };
  try {
    const saved = await saveCustomsJob(user, { id: body.id, kind: body.kind || "DUTY", clientKey: body.clientKey || "", consignee: body.consignee || "", blNumber: body.blNumber || "", payload: body.payload });
    try {
      const payload = body.payload && typeof body.payload === "object" ? body.payload as { lines?: Array<{ desc?: string; hs?: string; duty?: number }>; header?: { bl?: string } } : {};
      const { notifyDutyWarnings } = await import("@/server/duty-warnings");
      await notifyDutyWarnings(user, { id: saved.id, header: { bl: body.blNumber || payload.header?.bl }, lines: payload.lines || [] }, "save");
    } catch (error) {
      console.warn("Duty warning alert failed.", error instanceof Error ? error.message : error);
    }
    try {
      const payload = body.payload && typeof body.payload === "object" ? body.payload as { lines?: unknown[]; params?: Record<string, number> } : {};
      const { rowsFromDutyJob } = await import("@/lib/previous-capture");
      const { rememberPreviousRows } = await import("@/server/previous-values");
      await rememberPreviousRows(rowsFromDutyJob({
        id: saved.id,
        clientKey: body.clientKey,
        header: { consignee: body.consignee, bl: body.blNumber },
        params: payload.params,
        lines: Array.isArray(payload.lines) ? payload.lines as { desc?: string; hs?: string }[] : [],
      }));
    } catch (error) {
      console.warn("Previous values auto-save failed.", error instanceof Error ? error.message : error);
    }
    return NextResponse.json({ id: saved.id });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
