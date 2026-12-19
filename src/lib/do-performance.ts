import { addDays, asDate, formatDisplayDate, isoDate, nairobiToday } from "@/lib/dates";

/** Monday–Friday 08:00–17:00 Africa/Nairobi. Nairobi is UTC+3 all year. */
export const OFFICE_OPEN_HOUR = 8;
export const OFFICE_CLOSE_HOUR = 17;
export const WORKING_DAY_MINUTES = (OFFICE_CLOSE_HOUR - OFFICE_OPEN_HOUR) * 60;

export const DO_STEPS = [
  { key: "received", label: "Received" },
  { key: "eta", label: "ETA" },
  { key: "discharge", label: "Discharge" },
  { key: "gateIn", label: "Gate in" },
  { key: "pop", label: "POP attached" },
  { key: "paymentRequested", label: "Payment requested" },
  { key: "accountsApproved", label: "Accounts approved" },
  { key: "doPaid", label: "DO paid" },
  { key: "lodged", label: "DO lodged" },
  { key: "telex", label: "Telex released" },
  { key: "issued", label: "DO issued" },
] as const;

export type DoStepKey = (typeof DO_STEPS)[number]["key"];
export type Tone = "green" | "amber" | "red";

export type StepRule = {
  key: DoStepKey;
  label: string;
  /** Null means this step starts the clock and is not scored. */
  targetMinutes: number | null;
  role: string;
  owners: string[];
  backup: string;
};

/** Editable defaults. Accounts approval is 30 minutes. The others are starting points an admin can change. */
export const DEFAULT_STEP_RULES: StepRule[] = [
  { key: "received", label: "Received", targetMinutes: null, role: "DO Desk Controller", owners: ["Halima"], backup: "Anzal" },
  { key: "eta", label: "ETA", targetMinutes: 5 * WORKING_DAY_MINUTES, role: "DO Desk Controller", owners: ["Halima"], backup: "Anzal" },
  { key: "discharge", label: "Discharge", targetMinutes: 2 * WORKING_DAY_MINUTES, role: "DO Desk Controller", owners: ["Halima"], backup: "Anzal" },
  { key: "gateIn", label: "Gate in", targetMinutes: 4 * 60, role: "DO Desk Controller", owners: ["Halima"], backup: "Anzal" },
  { key: "pop", label: "POP attached", targetMinutes: 2 * 60, role: "DO team", owners: ["Anzal"], backup: "" },
  { key: "paymentRequested", label: "Payment requested", targetMinutes: 2 * 60, role: "Invoices", owners: ["Meshak", "Anis"], backup: "" },
  { key: "accountsApproved", label: "Accounts approved", targetMinutes: 30, role: "Accounts", owners: ["Najma"], backup: "" },
  { key: "doPaid", label: "DO paid", targetMinutes: 2 * 60, role: "Accountant", owners: ["Maryam"], backup: "" },
  { key: "lodged", label: "DO lodged", targetMinutes: 4 * 60, role: "Field team", owners: ["Qadarow", "Abdul Aziz"], backup: "" },
  { key: "telex", label: "Telex released", targetMinutes: 4 * 60, role: "DO Desk Controller", owners: ["Halima"], backup: "Anzal" },
  { key: "issued", label: "DO issued", targetMinutes: WORKING_DAY_MINUTES, role: "Head of DO team", owners: ["Zayyana"], backup: "Halima" },
];

export type StepStamp = { at: Date; by?: string };

export type DoClock = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  issued: boolean;
  steps: Partial<Record<DoStepKey, StepStamp>>;
};

export type StepResult = {
  key: DoStepKey;
  label: string;
  at: Date | null;
  by: string;
  dateOnly: boolean;
  role: string;
  owners: string[];
  ownerLabel: string;
  backup: string;
  targetMinutes: number | null;
  fromKey: DoStepKey | null;
  calendarMs: number | null;
  workingMs: number | null;
  comparedMs: number | null;
  outOfOrder: boolean;
  missing: boolean;
  scored: boolean;
  onTime: boolean | null;
  tone: Tone | null;
  slowest: boolean;
};

export type StuckStep = {
  key: DoStepKey;
  label: string;
  ownerLabel: string;
  role: string;
  calendarMs: number;
  workingMs: number;
};

export type DoScore = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  issued: boolean;
  steps: StepResult[];
  totalCalendarMs: number | null;
  totalWorkingMs: number | null;
  onTimeCount: number;
  measuredCount: number;
  score: number | null;
  tone: Tone | null;
  slowest: StepResult | null;
  stuck: StuckStep | null;
};

const STEP_KEYS = new Set<string>(DO_STEPS.map((step) => step.key));

function nairobiClock(ymd: string, hour: number, minute = 0): Date {
  const utcHour = hour - 3;
  return new Date(`${ymd}T${String(utcHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`);
}

/** Time that falls inside Monday–Friday 08:00–17:00 Nairobi. */
export function workingMs(start: Date, end: Date): number {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) return 0;
  const first = isoDate(start);
  const last = isoDate(end);
  if (!first || !last) return 0;
  let total = 0;
  let cursor = first;
  for (let guard = 0; guard < 800 && cursor <= last; guard += 1) {
    const weekday = new Date(`${cursor}T12:00:00.000Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      const open = nairobiClock(cursor, OFFICE_OPEN_HOUR).getTime();
      const close = nairobiClock(cursor, OFFICE_CLOSE_HOUR).getTime();
      const from = Math.max(open, start.getTime());
      const to = Math.min(close, end.getTime());
      if (to > from) total += to - from;
    }
    if (cursor === last) break;
    cursor = addDays(cursor, 1);
  }
  return total;
}

/** Date-only values are stored at 12:00 UTC so the Nairobi calendar day does not shift. */
export function isDateOnlyStamp(value: Date | string | null | undefined): boolean {
  const date = asDate(value);
  if (!date) return false;
  return date.toISOString().endsWith("T12:00:00.000Z");
}

export function ownerLabel(owners: string[], backup = ""): string {
  const names = owners.map((name) => name.trim()).filter(Boolean);
  const lead = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return backup.trim() ? `${lead} (backup ${backup.trim()})` : lead;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const sign = ms < 0 ? "−" : "";
  const abs = Math.abs(ms);
  if (abs < 500) return "0 min";
  const mins = Math.round(abs / 60000);
  if (mins < 1) return `${sign}${Math.round(abs / 1000)} sec`;
  if (mins < 60) return `${sign}${mins} min`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours < 48) return rem ? `${sign}${hours} h ${rem} min` : `${sign}${hours} h`;
  const days = Math.floor(hours / 24);
  const left = hours % 24;
  return left ? `${sign}${days} d ${left} h` : `${sign}${days} d`;
}

export function formatTarget(minutes: number | null): string {
  if (minutes == null) return "Starts the clock";
  if (minutes < 60) return `${minutes} min`;
  if (minutes % WORKING_DAY_MINUTES === 0) {
    const days = minutes / WORKING_DAY_MINUTES;
    return days === 1 ? "1 working day" : `${days} working days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return `${hours} h ${rem} min`;
}

export function toneForPercent(percent: number | null): Tone | null {
  if (percent == null) return null;
  if (percent >= 90) return "green";
  if (percent >= 70) return "amber";
  return "red";
}

export function toneLabel(tone: Tone | null): string {
  if (tone === "green") return "On time";
  if (tone === "amber") return "Watch";
  if (tone === "red") return "Late";
  return "—";
}

/**
 * Office time is the measure when any of it falls on a working day.
 * A wait that is entirely outside office hours is judged on the clock when the
 * target is shorter than one working day. A longer target stays on time until
 * office time actually starts.
 */
export function comparedMs(working: number, calendar: number, targetMinutes: number): number {
  if (working > 0) return working;
  if (targetMinutes >= WORKING_DAY_MINUTES) return 0;
  return Math.max(0, calendar);
}

/** How many times the target the step took. Above 1 means it missed. */
function delayRank(compared: number, targetMinutes: number): number {
  const target = targetMinutes * 60 * 1000;
  if (target <= 0) return compared > 0 ? Number.POSITIVE_INFINITY : 0;
  return compared / target;
}

function toneForDuration(compared: number, targetMinutes: number): { onTime: boolean; tone: Tone } {
  const target = targetMinutes * 60 * 1000;
  if (compared <= target) return { onTime: true, tone: "green" };
  if (compared <= target * 1.5) return { onTime: false, tone: "amber" };
  return { onTime: false, tone: "red" };
}

function ruleFor(rules: StepRule[], key: DoStepKey): StepRule {
  return rules.find((rule) => rule.key === key) ?? DEFAULT_STEP_RULES.find((rule) => rule.key === key)!;
}

export function scoreDo(clock: DoClock, rules: StepRule[] = DEFAULT_STEP_RULES, now = new Date()): DoScore {
  const steps: StepResult[] = [];
  let previous: { key: DoStepKey; at: Date } | null = null;
  for (const spec of DO_STEPS) {
    const rule = ruleFor(rules, spec.key);
    const stamp = clock.steps[spec.key];
    const owners = rule.owners.length ? rule.owners : ["Unassigned"];
    const base = {
      key: spec.key,
      label: rule.label || spec.label,
      by: (stamp?.by || "").trim(),
      dateOnly: Boolean(stamp && isDateOnlyStamp(stamp.at)),
      role: rule.role,
      owners,
      ownerLabel: ownerLabel(owners, rule.backup),
      backup: rule.backup,
      targetMinutes: rule.targetMinutes,
      slowest: false,
    };
    if (!stamp) {
      steps.push({
        ...base,
        at: null,
        dateOnly: false,
        fromKey: previous?.key ?? null,
        calendarMs: null,
        workingMs: null,
        comparedMs: null,
        outOfOrder: false,
        missing: true,
        scored: false,
        onTime: null,
        tone: null,
      });
      continue;
    }
    if (!previous || rule.targetMinutes == null) {
      steps.push({
        ...base,
        at: stamp.at,
        fromKey: previous?.key ?? null,
        calendarMs: null,
        workingMs: null,
        comparedMs: null,
        outOfOrder: false,
        missing: false,
        scored: false,
        onTime: null,
        tone: null,
      });
      previous = { key: spec.key, at: stamp.at };
      continue;
    }
    const calendarMs = stamp.at.getTime() - previous.at.getTime();
    if (calendarMs < 0) {
      steps.push({
        ...base,
        at: stamp.at,
        fromKey: previous.key,
        calendarMs,
        workingMs: null,
        comparedMs: null,
        outOfOrder: true,
        missing: false,
        scored: false,
        onTime: null,
        tone: null,
      });
      previous = { key: spec.key, at: stamp.at };
      continue;
    }
    const working = workingMs(previous.at, stamp.at);
    const compared = comparedMs(working, calendarMs, rule.targetMinutes);
    const judged = toneForDuration(compared, rule.targetMinutes);
    steps.push({
      ...base,
      at: stamp.at,
      fromKey: previous.key,
      calendarMs,
      workingMs: working,
      comparedMs: compared,
      outOfOrder: false,
      missing: false,
      scored: true,
      onTime: judged.onTime,
      tone: judged.tone,
    });
    previous = { key: spec.key, at: stamp.at };
  }

  const scored = steps.filter((step) => step.scored && step.comparedMs != null && step.targetMinutes != null);
  let slowest: StepResult | null = null;
  let bestRank = 1;
  for (const step of scored) {
    const rank = delayRank(step.comparedMs ?? 0, step.targetMinutes ?? 0);
    if (rank > bestRank) {
      bestRank = rank;
      slowest = step;
    }
  }
  if (slowest) slowest.slowest = true;
  const times = steps.filter((step) => step.at).map((step) => step.at!.getTime());
  const totalCalendarMs = times.length >= 2 ? Math.max(...times) - Math.min(...times) : null;
  const totalWorkingMs = totalCalendarMs == null ? null : workingMs(new Date(Math.min(...times)), new Date(Math.max(...times)));
  const onTimeCount = scored.filter((step) => step.onTime).length;
  const measuredCount = scored.length;
  const score = measuredCount ? Math.round((100 * onTimeCount) / measuredCount) : null;
  let stuck: StuckStep | null = null;
  if (!clock.issued) {
    let lastIndex = -1;
    steps.forEach((step, index) => {
      if (step.at) lastIndex = index;
    });
    const next = lastIndex >= 0 ? steps[lastIndex + 1] : steps.find((step) => step.missing);
    if (next && !next.at) {
      const from = lastIndex >= 0 ? steps[lastIndex].at : null;
      const calendar = from ? Math.max(0, now.getTime() - from.getTime()) : 0;
      stuck = {
        key: next.key,
        label: next.label,
        ownerLabel: next.ownerLabel,
        role: next.role,
        calendarMs: calendar,
        workingMs: from ? workingMs(from, now) : 0,
      };
    }
  }
  return {
    id: clock.id,
    blNumber: clock.blNumber,
    client: clock.client,
    consignee: clock.consignee,
    issued: clock.issued,
    steps,
    totalCalendarMs,
    totalWorkingMs,
    onTimeCount,
    measuredCount,
    score,
    tone: toneForPercent(score),
    slowest,
    stuck,
  };
}

export type StepStat = {
  key: DoStepKey;
  label: string;
  role: string;
  ownerLabel: string;
  targetMinutes: number | null;
  averageComparedMs: number | null;
  averageCalendarMs: number | null;
  averageWorkingMs: number | null;
  onTime: number;
  measured: number;
  percent: number | null;
  tone: Tone | null;
};

export type PerformanceSummary = {
  periodLabel: string;
  issuedCount: number;
  averageCalendarMs: number | null;
  medianCalendarMs: number | null;
  averageWorkingMs: number | null;
  medianWorkingMs: number | null;
  slowestStep: StepStat | null;
  onTime: number;
  measured: number;
  percent: number | null;
  tone: Tone | null;
  steps: StepStat[];
  coaching: string;
};

function average(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function durationPhrase(workingMsValue: number | null, calendarMsValue: number | null): string {
  if (workingMsValue != null && workingMsValue > 0 && calendarMsValue != null && Math.abs(workingMsValue - calendarMsValue) > 60_000) {
    return `${formatDuration(workingMsValue)} in office hours (${formatDuration(calendarMsValue)} on the clock)`;
  }
  return formatDuration(workingMsValue && workingMsValue > 0 ? workingMsValue : calendarMsValue);
}

export function summarisePerformance(files: DoScore[], periodLabel: string, rules: StepRule[] = DEFAULT_STEP_RULES): PerformanceSummary {
  const issued = files.filter((file) => file.issued);
  const steps: StepStat[] = DO_STEPS.map((spec) => {
    const rule = ruleFor(rules, spec.key);
    const samples = issued.flatMap((file) => file.steps.filter((step) => step.key === spec.key && step.scored));
    const onTime = samples.filter((step) => step.onTime).length;
    const measured = samples.length;
    const percent = measured ? Math.round((100 * onTime) / measured) : null;
    return {
      key: spec.key,
      label: rule.label,
      role: rule.role,
      ownerLabel: ownerLabel(rule.owners, rule.backup),
      targetMinutes: rule.targetMinutes,
      averageComparedMs: average(samples.map((step) => step.comparedMs ?? 0)),
      averageCalendarMs: average(samples.map((step) => step.calendarMs ?? 0)),
      averageWorkingMs: average(samples.map((step) => step.workingMs ?? 0)),
      onTime,
      measured,
      percent,
      tone: toneForPercent(percent),
    };
  });
  const measuredSteps = steps.filter((step) => step.measured > 0 && step.targetMinutes != null && step.averageComparedMs != null);
  let slowestStep: StepStat | null = null;
  let bestRank = 1;
  for (const step of measuredSteps) {
    const rank = delayRank(step.averageComparedMs ?? 0, step.targetMinutes ?? 0);
    if (rank > bestRank) {
      bestRank = rank;
      slowestStep = step;
    }
  }
  const onTime = issued.reduce((sum, file) => sum + file.onTimeCount, 0);
  const measured = issued.reduce((sum, file) => sum + file.measuredCount, 0);
  const percent = measured ? Math.round((100 * onTime) / measured) : null;
  const calendars = issued.map((file) => file.totalCalendarMs).filter((value): value is number => value != null);
  const workings = issued.map((file) => file.totalWorkingMs).filter((value): value is number => value != null);
  const coaching = coachingText({
    periodLabel,
    issuedCount: issued.length,
    onTime,
    measured,
    percent,
    slowest: slowestStep
      ? {
          label: slowestStep.label,
          average: durationPhrase(slowestStep.averageWorkingMs, slowestStep.averageCalendarMs),
          target: formatTarget(slowestStep.targetMinutes),
          owner: slowestStep.ownerLabel.replace(/\s+\(backup .+\)$/, ""),
        }
      : null,
  });
  return {
    periodLabel,
    issuedCount: issued.length,
    averageCalendarMs: average(calendars),
    medianCalendarMs: median(calendars),
    averageWorkingMs: average(workings),
    medianWorkingMs: median(workings),
    slowestStep,
    onTime,
    measured,
    percent,
    tone: toneForPercent(percent),
    steps,
    coaching,
  };
}

export function coachingText(input: {
  periodLabel: string;
  issuedCount: number;
  onTime: number;
  measured: number;
  percent: number | null;
  slowest: { label: string; average: string; target: string; owner: string } | null;
}): string {
  if (input.issuedCount === 0) return `${input.periodLabel}, no delivery orders were issued.`;
  const files = input.issuedCount === 1 ? "1 delivery order was issued" : `${input.issuedCount} delivery orders were issued`;
  const efficiency = input.measured
    ? `${input.onTime} of ${input.measured} measured steps were within target (${input.percent}%).`
    : "No step had both a start and an end time, so there is no on-time figure.";
  if (!input.slowest) return `${input.periodLabel}, ${files}. ${efficiency}`;
  return `${input.periodLabel}, ${input.slowest.label} took an average of ${input.slowest.average} against a ${input.slowest.target} target, which is the biggest delay. Owner: ${input.slowest.owner}. ${efficiency}`;
}

export type PerformanceSort = "time" | "working" | "score" | "bl" | "client" | "step";

export function sortPerformance(rows: DoScore[], sort: PerformanceSort, dir: "asc" | "desc"): DoScore[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const cmp = compareScore(a, b, sort);
    return cmp * sign || a.blNumber.localeCompare(b.blNumber);
  });
}

function compareScore(a: DoScore, b: DoScore, sort: PerformanceSort): number {
  if (sort === "bl") return a.blNumber.localeCompare(b.blNumber);
  if (sort === "client") return a.consignee.localeCompare(b.consignee);
  if (sort === "step") return (a.slowest?.label || "").localeCompare(b.slowest?.label || "");
  if (sort === "score") return (a.score ?? -1) - (b.score ?? -1);
  if (sort === "working") return (a.totalWorkingMs ?? -1) - (b.totalWorkingMs ?? -1);
  return (a.totalCalendarMs ?? -1) - (b.totalCalendarMs ?? -1);
}

/** The ten longest files, then ordered by the chosen column. */
export function slowestTen(rows: DoScore[], sort: PerformanceSort = "time", dir: "asc" | "desc" = "desc"): DoScore[] {
  const longest = sortPerformance(rows, "time", "desc").slice(0, 10);
  return sortPerformance(longest, sort, dir);
}

export function nairobiWeekStart(value: Date): string {
  const ymd = isoDate(value) || nairobiToday(value);
  const weekday = new Date(`${ymd}T12:00:00.000Z`).getUTCDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  return addDays(ymd, delta);
}

export type WeekPoint = { week: string; label: string; hours: number; count: number };

export function weeklyTrend(files: DoScore[]): WeekPoint[] {
  const buckets = new Map<string, number[]>();
  for (const file of files) {
    const issued = file.steps.find((step) => step.key === "issued" && step.at);
    if (!issued?.at || file.totalCalendarMs == null) continue;
    const week = nairobiWeekStart(issued.at);
    const list = buckets.get(week) || [];
    list.push(file.totalCalendarMs / 3_600_000);
    buckets.set(week, list);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([week, hours]) => ({
      week,
      label: formatDisplayDate(week).slice(0, 5),
      hours: hours.reduce((sum, value) => sum + value, 0) / hours.length,
      count: hours.length,
    }));
}

export function defaultPeriod(now = new Date()): { from: string; to: string; label: string } {
  const today = nairobiToday(now);
  const from = `${today.slice(0, 7)}-01`;
  return { from, to: today, label: "This month" };
}

export function periodLabel(from: string, to: string, now = new Date()): string {
  const current = defaultPeriod(now);
  if (from === current.from && to === current.to) return "This month";
  return `${formatDisplayDate(from)} to ${formatDisplayDate(to)}`;
}

export function parsePeriod(from: string | undefined, to: string | undefined, now = new Date()): { from: string; to: string; label: string } {
  const fallback = defaultPeriod(now);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(from || "") ? from! : fallback.from;
  const end = /^\d{4}-\d{2}-\d{2}$/.test(to || "") ? to! : fallback.to;
  if (start <= end) return { from: start, to: end, label: periodLabel(start, end, now) };
  return { from: end, to: start, label: periodLabel(end, start, now) };
}

export function parseSort(value: string | undefined): PerformanceSort {
  if (value === "working" || value === "score" || value === "bl" || value === "client" || value === "step" || value === "time") return value;
  return "time";
}

export function scoreListed(
  row: {
    id: string;
    blNumber: string;
    clientLabel: string;
    consigneeName: string;
    issued: boolean;
    doPaid: boolean;
    status: string;
    receivedAt?: Date | null;
    etaAt?: Date | null;
    dischargeAt?: Date | null;
    gateAt?: Date | null;
    popAt?: Date | null;
    popBy?: string;
    requestedAt?: Date | null;
    requestedBy?: string;
    reviewedAt?: Date | null;
    reviewedBy?: string;
    paidAt?: Date | null;
    paidByName?: string;
    lodgedAt?: Date | null;
    lodgedByName?: string;
    telexAt?: Date | null;
    telexBy?: string;
    issuedAt?: Date | null;
    issuedByName?: string;
  },
  rules: StepRule[] = DEFAULT_STEP_RULES,
  actors?: Partial<Record<DoStepKey, string>>,
  now = new Date(),
): DoScore {
  return scoreDo(deliveryClock({
    id: row.id,
    blNumber: row.blNumber,
    client: row.clientLabel,
    consignee: row.consigneeName,
    issued: row.issued,
    receivedAt: row.receivedAt,
    etaAt: row.etaAt,
    dischargeAt: row.dischargeAt,
    gateAt: row.gateAt,
    popAt: row.popAt,
    popBy: row.popBy,
    requestedAt: row.requestedAt,
    requestedBy: row.requestedBy,
    approvedAt: row.status === "APPROVED" ? row.reviewedAt : null,
    approvedBy: row.reviewedBy,
    paidAt: row.doPaid ? row.paidAt : null,
    paidBy: row.paidByName,
    lodgedAt: row.lodgedAt,
    lodgedBy: row.lodgedByName,
    telexAt: row.telexAt,
    telexBy: row.telexBy,
    issuedAt: row.issued ? row.issuedAt : null,
    issuedBy: row.issuedByName,
    actors,
  }), rules, now);
}

export function deliveryClock(input: {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  issued: boolean;
  receivedAt?: Date | null;
  etaAt?: Date | null;
  dischargeAt?: Date | null;
  gateAt?: Date | null;
  popAt?: Date | null;
  popBy?: string;
  requestedAt?: Date | null;
  requestedBy?: string;
  approvedAt?: Date | null;
  approvedBy?: string;
  paidAt?: Date | null;
  paidBy?: string;
  lodgedAt?: Date | null;
  lodgedBy?: string;
  telexAt?: Date | null;
  telexBy?: string;
  issuedAt?: Date | null;
  issuedBy?: string;
  actors?: Partial<Record<DoStepKey, string>>;
}): DoClock {
  const actors = input.actors || {};
  const put = (key: DoStepKey, at: Date | string | null | undefined, explicit = ""): StepStamp | undefined => {
    const date = asDate(at);
    if (!date) return undefined;
    return { at: date, by: explicit.trim() || actors[key] || "" };
  };
  return {
    id: input.id,
    blNumber: input.blNumber,
    client: input.client,
    consignee: input.consignee,
    issued: input.issued,
    steps: {
      received: put("received", input.receivedAt),
      eta: put("eta", input.etaAt),
      discharge: put("discharge", input.dischargeAt),
      gateIn: put("gateIn", input.gateAt),
      pop: put("pop", input.popAt, input.popBy),
      paymentRequested: put("paymentRequested", input.requestedAt, input.requestedBy),
      accountsApproved: put("accountsApproved", input.approvedAt, input.approvedBy),
      doPaid: put("doPaid", input.paidAt, input.paidBy),
      lodged: put("lodged", input.lodgedAt, input.lodgedBy),
      telex: put("telex", input.telexAt, input.telexBy),
      issued: put("issued", input.issuedAt, input.issuedBy),
    },
  };
}

export function inferActors(audits: { summary: string; userName: string }[]): Partial<Record<DoStepKey, string>> {
  const out: Partial<Record<DoStepKey, string>> = {};
  for (const row of audits) {
    const name = row.userName.trim();
    if (!name) continue;
    if (row.summary.startsWith("Created ") && !out.received) out.received = name;
    if (row.summary.includes("do:pop") && !out.pop) out.pop = name;
    if (/payment requested/i.test(row.summary) && !out.paymentRequested) out.paymentRequested = name;
    if (row.summary.startsWith("Approved DO payment") && !out.accountsApproved) out.accountsApproved = name;
    const paid = row.summary.match(/DO Paid by ([^.]+)/i);
    if (paid && !out.doPaid) out.doPaid = paid[1].trim();
    if (row.summary.startsWith("DO Lodged") && !out.lodged) out.lodged = name;
    if ((row.summary.startsWith("Telex Released") || row.summary.startsWith("Telex: YES")) && !out.telex) out.telex = name;
    if (row.summary.startsWith("DO Issued") && !out.issued) out.issued = name;
  }
  return out;
}

function cleanName(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function cleanNames(value: unknown): string[] {
  const raw = Array.isArray(value) ? value.join(",") : String(value ?? "");
  return raw.split(/,| and /i).map((part) => cleanName(part)).filter(Boolean).slice(0, 4);
}

export function resolveRules(saved: unknown): StepRule[] {
  const steps = saved && typeof saved === "object" && Array.isArray((saved as { steps?: unknown }).steps)
    ? (saved as { steps: unknown[] }).steps
    : [];
  return DEFAULT_STEP_RULES.map((rule) => {
    const found = steps.find((item) => item && typeof item === "object" && (item as { key?: string }).key === rule.key) as
      | { targetMinutes?: unknown; role?: unknown; owners?: unknown; backup?: unknown }
      | undefined;
    if (!found) return rule;
    const owners = cleanNames(found.owners);
    const target = rule.targetMinutes == null ? null : clampTarget(found.targetMinutes, rule.targetMinutes);
    return {
      ...rule,
      targetMinutes: target,
      role: cleanName(found.role) || rule.role,
      owners: owners.length ? owners : rule.owners,
      backup: cleanName(found.backup),
    };
  });
}

function clampTarget(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(Math.round(parsed), 60 * 24 * 30));
}

export function rulesFromFields(fields: Record<string, string>): { rules: StepRule[] } | { error: string } {
  const rules: StepRule[] = [];
  for (const rule of DEFAULT_STEP_RULES) {
    const owners = cleanNames(fields[`owners_${rule.key}`]);
    const role = cleanName(fields[`role_${rule.key}`]);
    if (!owners.length) return { error: `${rule.label} needs an owner.` };
    if (!role) return { error: `${rule.label} needs a role.` };
    let targetMinutes = rule.targetMinutes;
    if (rule.targetMinutes != null) {
      const hours = Number(fields[`hours_${rule.key}`] || "0");
      const minutes = Number(fields[`minutes_${rule.key}`] || "0");
      if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || minutes < 0 || minutes >= 60) {
        return { error: `${rule.label} needs a target in hours and minutes.` };
      }
      targetMinutes = Math.round(hours) * 60 + Math.round(minutes);
      if (targetMinutes > 60 * 24 * 30) return { error: `${rule.label} target is too large.` };
    }
    rules.push({
      ...rule,
      targetMinutes,
      role,
      owners,
      backup: cleanName(fields[`backup_${rule.key}`]),
    });
  }
  return { rules };
}

export function isStepKey(value: string): value is DoStepKey {
  return STEP_KEYS.has(value);
}
