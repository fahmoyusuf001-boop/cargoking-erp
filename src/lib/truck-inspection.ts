import { spareJobOdometerIssue, spareJobOdometerJumpWarn } from "@/lib/spares-jobs";
import { TYRE_POSITIONS } from "@/lib/tyres";

export const INSPECTION_REPORT_MIN = 20;
export const INSPECTION_STATUSES = ["GOOD", "FAIR", "DAMAGED"] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export const TRUCK_INSPECTION_TYRE_ITEMS = TYRE_POSITIONS.map((position) => ({
  key: `tyre-${position.key}`,
  label: `${position.label} tyre (tread, cuts, pressure)`,
  position: position.key,
}));

export const TRUCK_INSPECTION_ITEMS = [
  ...TRUCK_INSPECTION_TYRE_ITEMS,
  { key: "wheel-nuts", label: "Wheel nuts and studs" },
  { key: "brakes", label: "Brakes and air leaks" },
  { key: "lights", label: "Lights: headlights, brake lights, indicators, reflectors" },
  { key: "glass", label: "Windscreen, mirrors and glass, wipers" },
  { key: "cab", label: "Cab body, doors, seats and dashboard" },
  { key: "leaks", label: "Oil, coolant and diesel leaks" },
  { key: "battery-fuel", label: "Battery, fuel tank and cap" },
  { key: "fifth-wheel", label: "Fifth wheel and kingpin" },
  { key: "twist-locks", label: "Twist locks" },
  { key: "trailer", label: "Trailer chassis, floor and landing legs" },
  { key: "lines", label: "Air and electric lines between the prime mover and trailer" },
  { key: "suspension", label: "Suspension and air bags" },
  { key: "mudguards", label: "Mudguards and number plates" },
  { key: "safety", label: "Fire extinguisher, triangles and tools" },
] as const;

export function inspectionTyrePosition(itemKey: string): string | null {
  return TRUCK_INSPECTION_TYRE_ITEMS.find((item) => item.key === itemKey)?.position || null;
}

export function inspectionReportIssue(report: string): string | null {
  if (report.trim().length < INSPECTION_REPORT_MIN) return `Write the inspection report, at least ${INSPECTION_REPORT_MIN} characters`;
  return null;
}

export function inspectionStatusOk(value: string): value is InspectionStatus {
  return (INSPECTION_STATUSES as readonly string[]).includes(value);
}

export function inspectionDamageMessage(plate: string, label: string): string {
  return `${plate}: ${label} DAMAGED`;
}

export function inspectionOdometerIssue(odometerKm: number, lastKm: number | null): string | null {
  return spareJobOdometerIssue(odometerKm, lastKm);
}

export function inspectionOdometerJumpWarn(odometerKm: number, lastKm: number | null): boolean {
  return spareJobOdometerJumpWarn(odometerKm, lastKm);
}

export function inspectionListMatchesQuery(row: {
  driverName: string;
  inspectedByName: string;
  items?: { label: string; note: string; status: string }[];
}, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if (row.driverName.toLowerCase().includes(needle)) return true;
  if (row.inspectedByName.toLowerCase().includes(needle)) return true;
  return (row.items || []).some((item) => item.status === "DAMAGED" && (`${item.label} ${item.note}`.toLowerCase().includes(needle)));
}
