import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DocLink, SheetLink } from "@/components/file-link";
import { StatementSheet } from "@/components/statement-sheet";
import { can, canOverrideReady } from "@/lib/permissions";
import { checkStatement, statementDiff, type StatementLine, type StatementModel } from "@/lib/statement";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export default async function StatementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const statement = await prisma.statement.findUnique({ where: { id }, include: { client: true } });
  if (!statement) notFound();
  const model = statement.snapshot as StatementModel;
  const lines = model.lines as unknown as StatementLine[];
  const previous = await prisma.statement.findFirst({
    where: { clientId: statement.clientId, number: statement.number, version: { lt: statement.version } },
    orderBy: { version: "desc" },
  });
  const previousModel = previous ? (previous.snapshot as StatementModel) : null;
  const [bls, rules, cards] = await Promise.all([
    prisma.billOfLading.findMany({ where: { clientId: statement.clientId }, include: { customs: true, trips: { where: { deletedAt: null } }, consignee: true } }),
    prisma.addonRule.findMany({ where: { clientId: statement.clientId, active: true }, include: { consignee: true } }),
    prisma.rateCard.findMany({ where: { clientId: statement.clientId }, include: { consignee: true } }),
  ]);
  const checks = checkStatement({
    lines: lines.map((line) => ({
      ...line,
      status: line.amount == null ? (line.containerQty === "LOOSE" ? "NA" : "UNPRICED") : "PRICED",
      subrows: (line.subrows || []).map((sub) => ({ label: sub.label, amount: sub.amount, status: sub.amount == null ? "TO_CONFIRM" : "PRICED" })),
    })),
    sheetTotal: model.total,
    registered: bls.filter((bl) => bl.customs?.entryNumber).map((bl) => bl.blNumber),
    outsideTrips: bls.flatMap((bl) => bl.trips.filter((trip) => trip.outsideNairobi && !trip.extraWaived).map((trip) => ({ blNumber: bl.blNumber, destination: trip.destinationName, covered: false }))),
    addons: rules.map((rule) => ({ consignee: rule.consignee?.name || "", name: rule.name })),
    previous: previousModel?.lines.filter((line) => line.amount != null).map((line) => ({
      consignee: line.consignee,
      containerQty: line.containerQty,
      commodity: line.description,
      amount: line.amount as number,
    })),
    rateCard: cards.map((card) => ({
      consignee: card.consignee?.name || "",
      commodity: card.commodityGroup || "",
      containerSize: card.containerSize || "",
      amount: Number(card.amount),
    })),
  });
  const diff = previousModel ? statementDiff(previousModel, model) : [];
  return (
    <>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">{statement.client.name} · v{statement.version} · {statement.status}</p>
          <h1>{statement.number}</h1>
        </div>
        <div className="row">
          <Link className="btn secondary" href="/accounts/statements">Back</Link>
          <SheetLink className="btn secondary" href={`/api/export/statement/${statement.id}`}>Excel</SheetLink>
          <DocLink className="btn secondary" href={`/api/export/statement/${statement.id}?format=pdf`}>PDF</DocLink>
          <Link className="btn secondary" href="/accounts/statements">All statements</Link>
        </div>
      </div>
      {checks.length ? (
        <section className="section">
          <h2>Checks before this can be locked</h2>
          {checks.map((check, index) => <p key={index} className="warn">{check.message}</p>)}
          {can(user, "ACCOUNTS", "edit") ? (
            <form action="/api/forms" method="post" className="form-grid" style={{ marginTop: 10 }}>
              <input type="hidden" name="_action" value="lock-statement" />
              <input type="hidden" name="statementId" value={statement.id} />
              <input type="hidden" name="blocking" value={String(checks.length)} />
              <input type="hidden" name="_back" value={`/accounts/statements/${statement.id}`} />
              {canOverrideReady(user) ? <label className="field">Owner reason to lock anyway<input name="reason" /></label> : null}
              <button className="btn" type="submit" disabled={checks.length > 0 && !canOverrideReady(user)}>Lock statement</button>
            </form>
          ) : null}
        </section>
      ) : <p className="flash good">Checks passed.</p>}
      {diff.length ? <section className="section"><h2>Changes since v{previous?.version}</h2>{diff.map((line) => <p key={line}>{line}</p>)}</section> : null}
      <StatementSheet model={model} />
    </>
  );
}
