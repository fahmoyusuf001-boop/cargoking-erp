import { NextResponse } from "next/server";
import { runReminders } from "@/server/reminders";

function allowed(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") || "";
  return header === `Bearer ${secret}`;
}

async function sweep(req: Request) {
  if (!allowed(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await runReminders();
  return NextResponse.json({ ok: true, ...result });
}

export function GET(req: Request) {
  return sweep(req);
}

export function POST(req: Request) {
  return sweep(req);
}
