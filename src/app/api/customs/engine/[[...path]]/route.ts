import { NextResponse } from "next/server";
import { isSuperAdmin } from "@/lib/account-guards";
import { canUseCustoms, isAdmin } from "@/lib/permissions";
import { comparisonFromCrossCheck, comparisonFromDutyJob } from "@/lib/acd-compare";
import { compareOriginalToAcd } from "@/lib/scanner-risk";
import { rowsFromCrossCheck, rowsFromDutyJob, rowsFromIdf } from "@/lib/previous-capture";
import { getCurrentUser } from "@/lib/session";
import { rememberComparisons } from "@/server/acd-compare";
import { dutyFetch } from "@/server/duty-host";
import { rememberPreviousRows } from "@/server/previous-values";
import { crossCheckOriginalsError } from "@/lib/crosscheck-originals";

type DutyComment = { line?: number; level?: string; code?: string; raw?: string; msg?: string; confirmed?: unknown };

export const dynamic = "force-dynamic";

async function proxy(req: Request, path: string[]) {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const joined = path.join("/");
  const admin = isAdmin(user) || isSuperAdmin(user);
  const adminOnly = req.method === "POST" && joined === "current_rates";
  if (adminOnly && !admin) return NextResponse.json({ error: "Only an admin can change current rates" }, { status: 403 });
  const raw = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.from(await req.arrayBuffer());
  let crossForm: FormData | null = null;
  if (joined === "crosscheck" && req.method === "POST" && raw) {
    const type = req.headers.get("content-type") || "";
    crossForm = await new Request("http://local/crosscheck", { method: "POST", headers: { "content-type": type }, body: raw }).formData();
    const originalsError = crossCheckOriginalsError(crossForm);
    if (originalsError) return NextResponse.json({ error: originalsError }, { status: 400 });
  }
  let forwardReq = req;
  let upstreamBody = raw;
  if (crossForm) {
    const only = new FormData();
    const file = crossForm.get("file");
    if (file) only.set("file", file);
    forwardReq = new Request(req.url, { method: "POST", body: only });
    upstreamBody = Buffer.from(await forwardReq.clone().arrayBuffer());
  }
  const upstream = await dutyFetch(`/api/${joined}`, forwardReq, user.name, admin, upstreamBody);
  let body = new Uint8Array(await upstream.arrayBuffer());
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
        const packing = crossForm?.get("packingList");
        const invoice = crossForm?.get("invoice");
        const packingLines = packing instanceof File && packing.size ? await importLines(packing, req, user.name, admin) : [];
        const invoiceLines = invoice instanceof File && invoice.size ? await importLines(invoice, req, user.name, admin) : [];
        const acdLines = (report.lines || []).map((line: { desc?: string; hs?: string; inputs?: { gw?: number; qty?: number; fob?: number } }) => ({ desc: line.desc, hs: line.hs, gw: line.inputs?.gw, qty: line.inputs?.qty, fob: line.inputs?.fob }));
        const compared = compareOriginalToAcd(packingLines.length ? packingLines : invoiceLines, acdLines);
        const invoiceMissing = !(invoice instanceof File && invoice.size > 0);
        const packingMissing = !(packing instanceof File && packing.size > 0);
        const reasons = [
          packingMissing ? `Original PL: ${String(crossForm?.get("plReason") || "Not provided")}` : "",
          invoiceMissing ? `Original Invoice: ${String(crossForm?.get("invoiceReason") || "Not provided")}` : "",
        ].filter(Boolean).join(". ");
        const valueNotes: string[] = [];
        if (invoiceMissing) {
          const { checkDeclaredPrice } = await import("@/server/price-check");
          for (const line of acdLines) {
            const kg = Number(line.gw) || 0;
            const fob = Number(line.fob) || 0;
            if (!line.desc || !(kg > 0) || !(fob > 0)) continue;
            const checked = await checkDeclaredPrice({ description: line.desc, hsCode: line.hs || "", declaredPerKg: fob / kg, estimated: true });
            if (checked.advisory) valueNotes.push(checked.advisory);
          }
        }
        report.check_notes = [...compared.notes, ...valueNotes];
        report.scanner_risk = compared.scanner;
        try {
          const { crossCheckFxFlags, detectSheetCurrency, normalizeCurrency } = await import("@/lib/duty/invoice-currency");
          const { gridsFromWorkbook } = await import("@/lib/duty/packing-regroup");
          const original = (invoice instanceof File && invoice.size ? invoice : packing instanceof File && packing.size ? packing : null);
          let invoiceCurrency = "USD";
          let invoiceAmount = 0;
          if (original && /\.(xlsx|xlsm)$/i.test(original.name || "")) {
            const sheets = await gridsFromWorkbook(Buffer.from(await original.arrayBuffer()));
            const detected = detectSheetCurrency(sheets.flatMap((sheet) => sheet.rows));
            invoiceCurrency = detected.code;
            invoiceAmount = (invoiceLines.length ? invoiceLines : packingLines).reduce((sum, line) => sum + (Number(line.invoice_fob ?? line.fob) || 0), 0);
          } else if (invoiceLines.length || packingLines.length) {
            invoiceAmount = (invoiceLines.length ? invoiceLines : packingLines).reduce((sum, line) => sum + (Number(line.invoice_fob ?? line.fob) || 0), 0);
          }
          const sheetFob = (report.lines || []).reduce((sum: number, line: { inputs?: { fob?: number }; fob?: number }) => sum + (Number(line.inputs?.fob ?? line.fob) || 0), 0);
          const fxFlags = crossCheckFxFlags({
            sheetFx: Number(report.params?.fx) || 0,
            sheetCurrency: report.currency || report.params?.currency || "USD",
            sheetFob,
            sheetDutyKes: Number(report.sheet_total || report.app_total) || 0,
            calculatorFx: Number(crossForm?.get("calcFx")) || 0,
            calculatorCurrency: String(crossForm?.get("calcCurrency") || "USD"),
            invoiceCurrency: normalizeCurrency(invoiceCurrency),
            invoiceAmount,
            sourcePerUsd: Number(crossForm?.get("sourcePerUsd")) || 0,
            kesPerUsd: Number(crossForm?.get("calcFxUsd")) || Number(crossForm?.get("calcFx")) || 130,
          });
          report.fx_flags = fxFlags;
          if (fxFlags.length) {
            report.check_notes = [...(report.check_notes || []), ...fxFlags.map((flag) => flag.msg)];
            if (fxFlags.some((flag) => flag.level === "error")) {
              report.headline_level = "bad";
              report.headline = `${fxFlags[0].msg} ${report.headline || ""}`.trim();
            }
          }
        } catch (error) {
          console.warn("Cross Check FX comparison failed.", error instanceof Error ? error.message : error);
        }
        const comparison = comparisonFromCrossCheck({ ...report, file: report.file || (crossForm?.get("file") instanceof File ? (crossForm.get("file") as File).name : "") }, {
          header: report.header,
          lines: invoiceMissing ? acdLines.map((line: { desc?: string; hs?: string; gw?: number; qty?: number; fob?: number }) => ({ desc: line.desc, hs: line.hs, gw: line.gw, qty: line.qty, fob: line.fob })) : invoiceLines.map((line) => ({ ...line, invoice_fob: line.fob })),
          missingDocsReason: reasons,
          missingDocsBy: reasons ? user.name : "",
          scannerRiskNote: compared.scanner.join(" "),
          checkNotes: [...compared.notes, ...valueNotes].join(" "),
          packingLines,
          noInvoice: invoiceMissing,
        });
        await rememberComparisons([comparison]);
        body = new TextEncoder().encode(JSON.stringify(report));
      } else if (joined === "idf") {
        await rememberPreviousRows(rowsFromIdf(JSON.parse(text)));
      }
    } catch (error) {
      console.warn("Previous values auto-save failed.", error instanceof Error ? error.message : error);
    }
    if (joined === "jobs" || joined === "export" || joined === "estimate") {
      try {
        const { dutyJobFromRequest, notifyDutyWarnings } = await import("@/server/duty-warnings");
        const job = dutyJobFromRequest(raw, joined);
        if (job) {
          const saved = joined === "jobs" ? JSON.parse(new TextDecoder().decode(body)) as { id?: string } : {};
          let comments = job.comments;
          try {
            const calcBody = Buffer.from(JSON.stringify({ job, online: false }));
            const calcReq = new Request(req.url, { method: "POST", headers: { "content-type": "application/json" }, body: calcBody });
            const calcRes = await dutyFetch("/api/calc", calcReq, user.name, admin, calcBody);
            if (calcRes.ok) comments = ((await calcRes.json()) as { comments?: DutyComment[] }).comments || comments;
          } catch (error) {
            console.warn("Duty warning calc failed.", error instanceof Error ? error.message : error);
          }
          await notifyDutyWarnings(user, { ...job, id: saved.id || job.id, comments }, joined === "jobs" ? "save" : joined === "export" ? "export" : "estimate");
        }
      } catch (error) {
        console.warn("Duty warning alert failed.", error instanceof Error ? error.message : error);
      }
    }
  }
  const headers = new Headers();
  const type = upstream.headers.get("content-type");
  if (type) headers.set("content-type", type);
  const disposition = upstream.headers.get("content-disposition");
  if (disposition) headers.set("content-disposition", disposition);
  return new NextResponse(body, { status: upstream.status, headers });
}

async function importLines(file: File, req: Request, userName: string, admin: boolean) {
  const form = new FormData();
  form.set("file", file);
  const upload = new Request(req.url, { method: "POST", body: form });
  const body = Buffer.from(await upload.clone().arrayBuffer());
  const response = await dutyFetch("/api/import", upload, userName, admin, body);
  if (!response.ok) return [];
  const parsed = await response.json() as { lines?: { desc?: string; hs?: string; qty?: number; gw?: number; fob?: number; invoice_fob?: number }[] };
  return parsed.lines || [];
}

type Ctx = { params: Promise<{ path?: string[] }> };

export async function GET(req: Request, ctx: Ctx) {
  return proxy(req, (await ctx.params).path || []);
}
export async function POST(req: Request, ctx: Ctx) {
  return proxy(req, (await ctx.params).path || []);
}
