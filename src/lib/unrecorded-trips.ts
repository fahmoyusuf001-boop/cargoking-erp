import { normaliseContainer } from "@/lib/transport";

export type UnrecordedTrip = {
  containerId: string | null;
  containerNumber: string;
  truck: string;
  loadingDate: string | null;
};

export type UnrecordedContainer = {
  id: string;
  number: string;
  size: string;
  specialTag?: string | null;
  recorded: boolean;
  truck: string;
  loadingDate: string | null;
};

export type UnrecordedBl = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  dischargeDate: string;
  total: number;
  recorded: number;
  balance: number;
  note: string;
  containers: UnrecordedContainer[];
};

/** BLs discharged on this day or earlier stay off Unrecorded trips. */
export const UNRECORDED_DISCHARGE_AFTER = "2026-12-15";

export function containerTripStatus(recorded: boolean): "Recorded" | "Not recorded" {
  return recorded ? "Recorded" : "Not recorded";
}

export function notRecordedContainers(row: Pick<UnrecordedBl, "containers">): UnrecordedContainer[] {
  return row.containers.filter((container) => !container.recorded);
}

/** Same file discharge date Updates uses: earliest container date, otherwise the BL date. */
export function blDischargeDate(input: {
  blDischargeDate: string | null;
  containerDischargeDates: (string | null)[];
}): string | null {
  const dates = input.containerDischargeDates.filter((date): date is string => Boolean(date)).sort();
  return dates[0] || input.blDischargeDate || null;
}

/** Null or unset discharge dates are excluded: the BL cannot be shown as discharged after 15 Dec 2026. */
export function dischargedAfterCutoff(dischargeDate: string | null | undefined): boolean {
  return Boolean(dischargeDate && dischargeDate > UNRECORDED_DISCHARGE_AFTER);
}

export function tripMatchesContainer(trip: UnrecordedTrip, container: { id: string; number: string }): boolean {
  if (trip.containerId && trip.containerId === container.id) return true;
  const left = normaliseContainer(trip.containerNumber);
  const right = normaliseContainer(container.number);
  return Boolean(left && right && left === right);
}

function expectedTotal(listed: number, expectedCount?: number | null): number {
  const expected = Number(expectedCount);
  if (Number.isFinite(expected) && expected > listed) return Math.floor(expected);
  return listed;
}

export function unrecordedBl(input: {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  dischargeDate: string;
  containers: { id: string; number: string; size: string; specialTag?: string | null }[];
  trips: UnrecordedTrip[];
  expectedCount?: number | null;
}): UnrecordedBl | null {
  const containers = input.containers.map((container) => {
    const trip = normaliseContainer(container.number) ? input.trips.find((item) => tripMatchesContainer(item, container)) : undefined;
    return {
      id: container.id,
      number: container.number,
      size: container.size,
      specialTag: container.specialTag || null,
      recorded: Boolean(trip),
      truck: trip?.truck || "",
      loadingDate: trip?.loadingDate || null,
    };
  });
  const named = containers.filter((container) => normaliseContainer(container.number));
  if (!named.length) {
    const total = expectedTotal(Math.max(containers.length, 1), input.expectedCount);
    const recorded = input.trips.length;
    const balance = total - recorded;
    if (balance <= 0) return null;
    return {
      id: input.id,
      blNumber: input.blNumber,
      client: input.client,
      consignee: input.consignee,
      dischargeDate: input.dischargeDate,
      total,
      recorded,
      balance,
      note: `No container numbers are listed on this BL yet. ${total} container${total === 1 ? "" : "s"} expected, ${recorded} trip${recorded === 1 ? "" : "s"} recorded, ${balance} remaining.`,
      containers,
    };
  }
  const recorded = named.filter((container) => container.recorded).length;
  const total = expectedTotal(named.length, input.expectedCount);
  const balance = total - recorded;
  if (balance <= 0) return null;
  return {
    id: input.id,
    blNumber: input.blNumber,
    client: input.client,
    consignee: input.consignee,
    dischargeDate: input.dischargeDate,
    total,
    recorded,
    balance,
    note: total > named.length ? `${total - named.length} container${total - named.length === 1 ? "" : "s"} still have no container number.` : "",
    containers,
  };
}

export function unrecordedMatches(row: UnrecordedBl, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${row.blNumber} ${row.client} ${row.consignee} ${row.containers.map((container) => container.number).join(" ")}`.toLowerCase();
  const compact = hay.replace(/[\s-]+/g, "");
  return words.every((word) => hay.includes(word) || compact.includes(word.replace(/[\s-]+/g, "")));
}
