import { prisma } from "@/lib/prisma";
import { clientLabel } from "@/lib/office";
import { specialCargoLabel, TRANSPORT_TYPE_LABEL, transportTypeFromStored } from "@/lib/transport-rates";

export async function listActiveSpecialCargo() {
  const rows = await prisma.container.findMany({
    where: {
      bl: { closedAt: null },
      emptyReturn: null,
      trips: { none: { deletedAt: null, status: "DELIVERED" } },
      OR: [
        { transportType: { in: ["OPEN_TOP", "FLAT_RACK", "OOG", "DG", "REEFER"] } },
        { dg: true },
        { containerType: { in: ["OPEN_TOP", "FLAT_RACK", "REEFER"] } },
        { bl: { dangerousCargo: true } },
      ],
    },
    select: {
      id: true,
      number: true,
      status: true,
      dg: true,
      transportType: true,
      containerType: true,
      blId: true,
      bl: {
        select: {
          blNumber: true,
          officeClient: true,
          officeClientOther: true,
          finalDestinationTown: true,
          dangerousCargo: true,
          imdgClass: true,
          unNumber: true,
          stage: true,
        },
      },
    },
    orderBy: { number: "asc" },
  });
  return rows.flatMap((row) => {
    const label = specialCargoLabel({ ...row, dangerousCargo: row.bl.dangerousCargo });
    if (!label) return [];
    const dgDetail = label === "DG"
      ? [row.bl.imdgClass ? `Class ${row.bl.imdgClass}` : "", row.bl.unNumber ? (/^UN/i.test(row.bl.unNumber.trim()) ? row.bl.unNumber.trim() : `UN ${row.bl.unNumber.trim()}`) : ""].filter(Boolean).join(" ")
      : "";
    return [{
      id: row.id,
      blId: row.blId,
      number: row.number,
      label,
      blNumber: row.bl.blNumber,
      client: clientLabel(row.bl.officeClient, row.bl.officeClientOther),
      destination: row.bl.finalDestinationTown || "—",
      status: row.status || row.bl.stage,
      dgDetail,
    }];
  });
}

export async function raiseSpecialCargoAlert(containerId: string) {
  if (!prisma.container?.findUnique || !prisma.officeAlert?.findFirst) return;
  const container = await prisma.container.findUnique({
    where: { id: containerId },
    select: {
      id: true,
      number: true,
      blId: true,
      dg: true,
      transportType: true,
      containerType: true,
      bl: { select: { blNumber: true, dangerousCargo: true } },
    },
  });
  if (!container) return;
  const type = transportTypeFromStored(container);
  const markedOpenTop = type === "OPEN_TOP";
  const markedDg = type === "DG" || container.dg || container.bl.dangerousCargo === true;
  if (!markedOpenTop && !markedDg) return;
  const existing = await prisma.officeAlert.findFirst({ where: { kind: "SPECIAL_CARGO", containerId: container.id }, select: { id: true } });
  if (existing) return;
  const label = markedOpenTop ? TRANSPORT_TYPE_LABEL.OPEN_TOP : "DG";
  await prisma.officeAlert.create({
    data: {
      module: "TRANSPORT",
      kind: "SPECIAL_CARGO",
      blId: container.blId,
      containerId: container.id,
      message: `${container.number} on ${container.bl.blNumber} is marked ${label}. Transport team and admins: check permits and the rate card. /bls/${container.blId}`,
      status: "OPEN",
    },
  });
}

export async function raiseSpecialCargoAlertsForBl(blId: string) {
  if (!prisma.container?.findMany) return;
  const containers = await prisma.container.findMany({ where: { blId }, select: { id: true } });
  for (const container of containers) await raiseSpecialCargoAlert(container.id);
}
