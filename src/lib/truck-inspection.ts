import { spareJobOdometerIssue, spareJobOdometerJumpWarn } from "@/lib/spares-jobs";

export const INSPECTION_REPORT_MIN = 20;
export const INSPECTION_STATUSES = ["GOOD", "FAIR", "DAMAGED"] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export const TRUCK_INSPECTION_ITEMS = [
  { key: "tyre-steer-left", label: "Steer left tyre (tread, cuts, pressure)" },
  { key: "tyre-steer-right", label: "Steer right tyre (tread, cuts, pressure)" },
  { key: "tyre-drive-left", label: "Drive left tyre (tread, cuts, pressure)" },
  { key: "tyre-drive-right", label: "Drive right tyre (tread, cuts, pressure)" },
  { key: "tyre-trailer-left-front", label: "Trailer left front tyre (tread, cuts, pressure)" },
  { key: "tyre-trailer-right-front", label: "Trailer right front tyre (tread, cuts, pressure)" },
  { key: "tyre-trailer-left-rear", label: "Trailer left rear tyre (tread, cuts, pressure)" },
  { key: "tyre-trailer-right-rear", label: "Trailer right rear tyre (tread, cuts, pressure)" },
  { key: "tyre-spare", label: "Spare tyre (tread, cuts, pressure)" },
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
