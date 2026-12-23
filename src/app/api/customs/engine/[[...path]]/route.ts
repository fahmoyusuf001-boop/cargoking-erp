import { NextResponse } from "next/server";
import { isSuperAdmin } from "@/lib/account-guards";
import { canUseCustoms, isAdmin } from "@/lib/permissions";
import { comparisonFromCrossCheck, comparisonFromDutyJob } from "@/lib/acd-compare";
import { rowsFromCrossCheck, rowsFromDutyJob, rowsFromIdf } from "@/lib/previous-capture";
import { getCurrentUser } from "@/lib/session";
import { rememberComparisons } from "@/server/acd-compare";
import { dutyFetch } from "@/server/duty-host";
import { rememberPreviousRows } from "@/server/previous-values";

export const dynamic = "force-dynamic";

async function proxy(req: Request, path: string[]) {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const joined = path.join("/");
  const admin = isAdmin(user) || isSuperAdmin(user);
  const adminOnly = req.method === "POST" && joined === "current_rates";
  if (adminOnly && !admin) return NextResponse.json({ error: "Only an admin can change current rates" }, { status: 403 });
  const raw = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.from(await req.arrayBuffer());
  const upstream = await dutyFetch(`/api/${joined}`, req, user.name, admin, raw);
  const body = new Uint8Array(await upstream.arrayBuffer());
  if (upstream.ok && req.method === "POST" && raw) {
    try {
      const text = new TextDecoder().decode(body);
      if (joined === "jobs") {
        const job = JSON.parse(raw.toString("utf8")) as Parameters<typeof comparisonFromDutyJob>[0];
        const saved = JSON.parse(text) as { id?: string };
        const fullJob = { ...job, id: saved.id || job.id };
        await rememberPreviousRows(rowsFromDutyJob(fullJob));
        await rememberComparisons([comparisonFromDutyJob(fullJob)]);
      } else if (joined === "crosscheck") {
        const report = JSON.parse(text);
        await rememberPreviousRows(rowsFromCrossCheck(report));
        const type = req.headers.get("content-type") || "";
        let original: { header?: { consignee?: string }; lines?: { desc?: string; hs?: string; fob?: number; invoice_fob?: number }[] } | null = null;
        if (type.includes("multipart/form-data")) {
          const form = await new Request("http://local/crosscheck", { method: "POST", headers: { "content-type": type }, body: raw }).formData();
          const packed = form.get("original");
          if (typeof packed === "string" && packed.trim()) original = JSON.parse(packed);
        }
        await rememberComparisons([comparisonFromCrossCheck(report, original)]);
      } else if (joined === "idf") {
        await rememberPreviousRows(rowsFromIdf(JSON.parse(text)));
      }
    } catch (error) {
      console.warn("Previous values auto-save failed.", error instanceof Error ? error.message : error);
    }
  }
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
