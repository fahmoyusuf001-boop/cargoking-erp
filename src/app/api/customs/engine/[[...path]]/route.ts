import { NextResponse } from "next/server";
import { isSuperAdmin } from "@/lib/account-guards";
import { canUseCustoms, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { dutyFetch } from "@/server/duty-host";

export const dynamic = "force-dynamic";

async function proxy(req: Request, path: string[]) {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const joined = path.join("/");
  const admin = isAdmin(user) || isSuperAdmin(user);
  const adminOnly = req.method === "POST" && joined === "current_rates";
  if (adminOnly && !admin) return NextResponse.json({ error: "Only an admin can change current rates" }, { status: 403 });
  const upstream = await dutyFetch(`/api/${joined}`, req, user.name, admin);
  const body = new Uint8Array(await upstream.arrayBuffer());
  const headers = new Headers();
  const type = upstream.headers.get("content-type");
  if (type) headers.set("content-type", type);
  const disposition = upstream.headers.get("content-disposition");
  if (disposition) headers.set("content-disposition", disposition);
  return new NextResponse(body, { status: upstream.status, headers });
}

type Ctx = { params: Promise<{ path?: string[] }> };

export async function GET(req: Request, ctx: Ctx) {
  return proxy(req, (await ctx.params).path || []);
}
export async function POST(req: Request, ctx: Ctx) {
  return proxy(req, (await ctx.params).path || []);
}
