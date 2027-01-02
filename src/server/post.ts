import type { Currency, JournalSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { linesBalance, type DraftLine } from "@/lib/accounts";

export async function postJournal(entry: {
  date: Date;
  memo: string;
  currency: Currency;
  fxRate: number;
  source: JournalSource;
  sourceId?: string | null;
  blId?: string | null;
  userId?: string | null;
  lines: DraftLine[];
}) {
  if (!linesBalance(entry.lines)) throw new Error(`Unbalanced journal: ${entry.memo}`);
  const accounts = await prisma.account.findMany();
  const ids = new Map(accounts.map((account) => [account.code, account.id]));
  for (const line of entry.lines) {
    if (!ids.has(line.account)) throw new Error(`Missing account ${line.account}`);
  }
  return prisma.journalEntry.create({
    data: {
      date: entry.date,
      memo: entry.memo,
      currency: entry.currency,
      fxRate: entry.fxRate,
      source: entry.source,
      sourceId: entry.sourceId ?? null,
      blId: entry.blId ?? null,
      createdById: entry.userId ?? null,
      lines: {
        create: entry.lines.map((line) => ({
          accountId: ids.get(line.account)!,
          debit: line.debit,
          credit: line.credit,
        })),
      },
    },
  });
}
