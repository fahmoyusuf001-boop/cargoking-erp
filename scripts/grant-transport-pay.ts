import { PrismaClient } from "@prisma/client";
import { TRANSPORT_PAY, TRANSPORT_PAY_NAMES, matchFirstName, roleReceivesTransportPay } from "../src/lib/transport-pay-access";

const prisma = new PrismaClient();

export async function grantTransportPay(db: PrismaClient = prisma) {
  const roles = await db.role.findMany({ include: { grants: true } });
  for (const role of roles) {
    if (!roleReceivesTransportPay(role)) continue;
    await db.roleGrant.upsert({
      where: { roleId_key: { roleId: role.id, key: TRANSPORT_PAY } },
      update: {},
      create: { roleId: role.id, key: TRANSPORT_PAY },
    });
    console.log(`transport.pay role: ${role.name} (${role.key})`);
  }
  const people = await db.user.findMany({
    where: { deletedAt: null },
    include: { roles: { include: { role: { include: { grants: true } } } }, userPermissions: true },
  });
  for (const wanted of TRANSPORT_PAY_NAMES) {
    const match = matchFirstName(people, wanted);
    if (match.status === "none") {
      console.log(`transport.pay skipped ${wanted}: no user with that first name`);
      continue;
    }
    if (match.status === "many") {
      console.log(`transport.pay skipped ${wanted}: ${match.count} users share that first name`);
      continue;
    }
    const person = people.find((user) => user.id === match.person.id);
    if (!person) continue;
    const viaRole = person.roles.some((row) => roleReceivesTransportPay(row.role) || row.role.grants.some((grant) => grant.key === TRANSPORT_PAY));
    if (viaRole) {
      console.log(`transport.pay ${person.name}: already covered by a role`);
      continue;
    }
    await db.userPermission.upsert({
      where: { userId_key: { userId: person.id, key: TRANSPORT_PAY } },
      update: {},
      create: { userId: person.id, key: TRANSPORT_PAY },
    });
    console.log(`transport.pay ${person.name}: per-user grant`);
  }
  const holders = await db.user.findMany({
    where: { deletedAt: null },
    include: { roles: { include: { role: { include: { grants: true } } } }, userPermissions: true },
    orderBy: { name: "asc" },
  });
  for (const person of holders) {
    const roleNames = person.roles.filter((row) => row.role.grants.some((grant) => grant.key === TRANSPORT_PAY) || roleReceivesTransportPay(row.role)).map((row) => row.role.name);
    const direct = person.userPermissions.some((grant) => grant.key === TRANSPORT_PAY);
    const superAdmin = person.roles.some((row) => row.role.key === "SUPER_ADMIN");
    if (!roleNames.length && !direct && !superAdmin) continue;
    const via = [roleNames.length ? `role ${roleNames.join(", ")}` : "", direct ? "per-user grant" : "", superAdmin && !roleNames.length ? "Super Admin" : ""].filter(Boolean).join("; ");
    console.log(`transport.pay holder: ${person.name} via ${via}`);
  }
}

const entry = process.argv[1] || "";
if (entry.endsWith("grant-transport-pay.ts") || entry.endsWith("grant-transport-pay.js")) {
  grantTransportPay()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
