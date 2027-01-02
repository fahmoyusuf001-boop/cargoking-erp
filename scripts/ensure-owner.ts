import { PrismaClient } from "@prisma/client";
import { ensureOwner } from "../src/lib/ensure-owner";

const prisma = new PrismaClient();
const requireEnv = process.argv.includes("--require");

ensureOwner(prisma, { requireEnv })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
