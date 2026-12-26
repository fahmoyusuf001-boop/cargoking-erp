import { daysBetween } from "@/lib/dates";

export type FileFlag = {
  id: "eta-mismatch" | "discharge-lag" | "gate-future" | "gate-before-arrival" | "gate-before-discharge" | "discharge-before-eta";
  tone: "amber" | "red";
  field: "eta" | "discharge" | "gateIn" | "status";
  text: string;
};

const LAG_STATUSES = new Set(["BERTHED", "DISCHARGING", "SAILED"]);

export function dayMonth(iso: string | null | undefined): string {
  const [year, month, day] = (iso || "").slice(0, 10).split("-");
  if (!year || !month || !day) return "";
  return `${day}/${month}`;
}

export function threeHourKey(now: Date): string {
  const block = Math.floor(now.getUTCHours() / 3) * 3;
  return `${now.toISOString().slice(0, 10)}T${String(block).padStart(2, "0")}Z`;
}

function present(dates: (string | null | undefined)[]): string[] {
  return dates.map((date) => date?.slice(0, 10) || "").filter(Boolean);
}

/** Soft warnings only. None of these stop a save. */
export function fileFlags(input: {
  today: string;
  fileEta?: string | null;
  portEta?: string | null;
  portStatus?: string | null;
  dischargeDate?: string | null;
  gateInDates?: (string | null | undefined)[];
}): FileFlag[] {
  const flags: FileFlag[] = [];
  const fileEta = input.fileEta?.slice(0, 10) || "";
  const portEta = input.portEta?.slice(0, 10) || "";
  const discharge = input.dischargeDate?.slice(0, 10) || "";
  const gates = present(input.gateInDates || []);
  const today = input.today.slice(0, 10);
  const arrival = portEta || fileEta;

  if (fileEta && portEta && Math.abs(daysBetween(fileEta, portEta)) >= 1) {
    flags.push({
      id: "eta-mismatch",
      tone: "amber",
      field: "eta",
      text: `Port says ${dayMonth(portEta)}, file says ${dayMonth(fileEta)}`,
    });
  }

  if (!discharge && input.portStatus && LAG_STATUSES.has(input.portStatus)) {
    const where = input.portStatus === "SAILED" ? "sailed" : input.portStatus === "DISCHARGING" ? "berthed and discharging" : "berthed";
    flags.push({
      id: "discharge-lag",
      tone: "red",
      field: "status",
      text: `Port shows this vessel is ${where}, but the file is still Awaiting discharge`,
    });
  }

  if (gates.some((gate) => gate > today)) {
    flags.push({ id: "gate-future", tone: "amber", field: "gateIn", text: "Gate-in is in the future" });
  }
  if (arrival && gates.some((gate) => gate < arrival)) {
    flags.push({ id: "gate-before-arrival", tone: "amber", field: "gateIn", text: "Gate-in is before the vessel arrival" });
  }
  if (discharge && gates.some((gate) => gate < discharge)) {
    flags.push({ id: "gate-before-discharge", tone: "amber", field: "gateIn", text: "Gate-in is before the discharge date" });
  }
  if (discharge && fileEta && daysBetween(discharge, fileEta) > 3) {
    flags.push({ id: "discharge-before-eta", tone: "amber", field: "discharge", text: "Discharge date is more than 3 days before the ETA" });
  }
  return flags;
}

export function savedWithFlagNote(flags: FileFlag[]): string {
  if (!flags.length) return "";
  return `saved with flag: ${flags.map((flag) => flag.text).join("; ")}`;
}

export function flagsBlockSave(): boolean {
  return false;
}
