import { NextResponse } from "next/server";
import { runOwnFleetJobs } from "@/server/own-fleet-loads";

async function sweep(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "disabled" }, { status: 404 });
  const header = req.headers.get("authorization") || "";
  if (header !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await runOwnFleetJobs();
  return NextResponse.json({ ok: true, ...result });
}

export function GET(req: Request) {
  return sweep(req);
}

export function POST(req: Request) {
  return sweep(req);
}
