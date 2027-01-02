import { NextResponse } from "next/server";
import { runDetentionMail } from "@/server/detention-mail";
import { runEmptyReturnJobs } from "@/server/transport-store";

async function sweep(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "disabled" }, { status: 404 });
  const header = req.headers.get("authorization") || "";
  if (header !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const result = await runDetentionMail(new Date(), { dry });
  const empty = dry ? null : await runEmptyReturnJobs();
  return NextResponse.json({
    ok: true,
    dry,
    result: result.result,
    send: result.send,
    subject: result.subject,
    containers: result.detention.length,
    totalUsd: result.totalUsd,
    guarantees: result.guarantees.length,
    to: result.to,
    emptyAlerts: empty,
  });
}

export function GET(req: Request) {
  return sweep(req);
}

export function POST(req: Request) {
  return sweep(req);
}
