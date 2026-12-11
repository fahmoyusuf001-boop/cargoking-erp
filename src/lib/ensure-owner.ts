import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";
import { bootstrapAction, demoAccountEmails } from "./bootstrap";
import { permissionsFor, ROLE_PRESETS } from "./permissions";

async function syncRole(prisma: PrismaClient, key: "OWNER" | "SUPER_ADMIN"): Promise<string> {
  const preset = ROLE_PRESETS.find((role) => role.key === key);
  if (!preset) throw new Error(`${key} role preset is missing`);
  const role = await prisma.role.upsert({
    where: { key },
    update: { name: preset.name, description: preset.description },
    create: { key, name: preset.name, description: preset.description, system: true },
  });
  const grants = permissionsFor([key]);
  for (const [moduleKey, permission] of Object.entries(grants)) {
    await prisma.rolePermission.upsert({
      where: { roleId_module: { roleId: role.id, module: moduleKey as never } },
      update: { canView: permission.view, canEdit: permission.edit },
      create: { roleId: role.id, module: moduleKey as never, canView: permission.view, canEdit: permission.edit },
    });
  }
  return role.id;
}

export async function removeDemoAccounts(prisma: PrismaClient, ownerEmail?: string | null): Promise<number> {
  const users = await prisma.user.findMany({ select: { id: true, email: true } });
  const doomed = new Set(demoAccountEmails(users.map((user) => user.email), ownerEmail));
  const ids = users.filter((user) => doomed.has(user.email.trim().toLowerCase())).map((user) => user.id);
  if (ids.length === 0) {
    console.log("No demo accounts to remove.");
    return 0;
  }
  await prisma.auditLog.updateMany({ where: { userId: { in: ids } }, data: { userId: null } });
  await prisma.billOfLading.updateMany({ where: { allocatedToId: { in: ids } }, data: { allocatedToId: null } });
  const removed = await prisma.user.deleteMany({ where: { id: { in: ids } } });
  console.log(`Removed ${removed.count} demo account(s). The owner and other accounts were left in place.`);
  return removed.count;
}

export async function ensureOwner(prisma: PrismaClient, options: { requireEnv: boolean }): Promise<void> {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase() ?? "";
  await removeDemoAccounts(prisma, email);
  const roleId = await syncRole(prisma, "OWNER");
  const superId = await syncRole(prisma, "SUPER_ADMIN");
  const name = process.env.OWNER_NAME?.trim() ?? "";
  const password = process.env.OWNER_PASSWORD ?? "";
  const userCount = await prisma.user.count();
  const existing = email ? await prisma.user.findUnique({ where: { email } }) : null;
  const action = bootstrapAction({
    requireEnv: options.requireEnv,
    userCount,
    email,
    name,
    password,
    emailExists: Boolean(existing),
  });

  if (action === "skip-existing-users") {
    console.log("Users already exist. Owner bootstrap skipped.");
    return;
  }
  if (action === "missing-env") {
    const message = "Set OWNER_EMAIL, OWNER_NAME and OWNER_PASSWORD to create the owner.";
    if (options.requireEnv) {
      console.error(message);
      process.exitCode = 1;
      return;
    }
    console.log(`No users yet. ${message}`);
    return;
  }
  if (action === "weak-password") {
    console.error("OWNER_PASSWORD must be at least 8 characters.");
    process.exitCode = 1;
    return;
  }

  if (action === "already-exists" && existing) {
    await prisma.user.update({ where: { id: existing.id }, data: { active: true } });
    await prisma.userRole.deleteMany({ where: { userId: existing.id } });
    await prisma.userRole.createMany({ data: [{ userId: existing.id, roleId }, { userId: existing.id, roleId: superId }] });
    console.log(`Owner ${email} is Admin and active. Password and email were left unchanged.`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.create({
    data: {
      email,
      name,
      passwordHash,
      active: true,
      roles: { create: [{ roleId }, { roleId: superId }] },
    },
  });
  console.log(`Created owner ${email}.`);
}
