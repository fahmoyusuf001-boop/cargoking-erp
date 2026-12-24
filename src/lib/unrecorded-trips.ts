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
  recorded: boolean;
  truck: string;
  loadingDate: string | null;
};

export type UnrecordedBl = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  total: number;
  recorded: number;
  balance: number;
  note: string;
  containers: UnrecordedContainer[];
};

export function tripMatchesContainer(trip: UnrecordedTrip, container: { id: string; number: string }): boolean {
  if (trip.containerId && trip.containerId === container.id) return true;
  const left = normaliseContainer(trip.containerNumber);
  const right = normaliseContainer(container.number);
  return Boolean(left && right && left === right);
}

export function unrecordedBl(input: {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  containers: { id: string; number: string; size: string }[];
  trips: UnrecordedTrip[];
}): UnrecordedBl | null {
  const containers = input.containers.map((container) => {
    const trip = input.trips.find((item) => tripMatchesContainer(item, container));
    return {
      id: container.id,
      number: container.number,
      size: container.size,
      recorded: Boolean(trip),
      truck: trip?.truck || "",
      loadingDate: trip?.loadingDate || null,
    };
  });
  if (!containers.length) {
    const recorded = input.trips.length;
    if (recorded > 0) return null;
    return {
      id: input.id,
      blNumber: input.blNumber,
      client: input.client,
      consignee: input.consignee,
      total: 0,
      recorded: 0,
      balance: 1,
      note: "No container numbers are listed on this BL yet. It stays here until a trip is recorded or the containers are added.",
      containers: [],
    };
  }
  const recorded = containers.filter((container) => container.recorded).length;
  const balance = containers.length - recorded;
  if (balance <= 0) return null;
  return {
    id: input.id,
    blNumber: input.blNumber,
    client: input.client,
    consignee: input.consignee,
    total: containers.length,
    recorded,
    balance,
    note: "",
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
