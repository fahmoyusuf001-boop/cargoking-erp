import type { ModuleKey } from "./permissions";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export async function writeAudit(entry: {
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  module?: ModuleKey | null;
  moneyRecord?: boolean;
  summary: string;
  before?: unknown;
  after?: unknown;
  blId?: string | null;
}, db: { auditLog: { create: typeof prisma.auditLog.create } } = prisma) {
  await db.auditLog.create({
    data: {
      userId: entry.userId ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      module: entry.module ?? null,
      moneyRecord: entry.moneyRecord ?? false,
      summary: entry.summary.slice(0, 500),
      before: entry.before === undefined ? undefined : (entry.before as Prisma.InputJsonValue),
      after: entry.after === undefined ? undefined : (entry.after as Prisma.InputJsonValue),
      blId: entry.blId ?? null,
    },
  });
}
