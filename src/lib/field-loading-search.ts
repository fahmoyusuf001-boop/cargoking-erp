import { formatDisplayDate, isoDate } from "@/lib/dates";
import {
  containerKey,
  displayBlNumber,
  doIssuedOnDeliveryTab,
  entryRegistered,
  fieldClearancePlace,
  fieldClientName,
  fieldLoadPack,
  type FieldLoadingTab,
} from "@/lib/field-loading";
import { compactCode } from "@/lib/module-search";

export type FieldSearchStage = "awaiting" | "pending" | "gateout" | "delivered";

export type FieldSearchLoading = {
  gateOutAt?: Date | string | null;
  lines: { containerNumber: string; gateOutAt?: Date | string | null }[];
};

export type FieldSearchRecord = {
  id: string;
  blNumber: string;
  officeClient?: string | null;
  officeClientOther?: string | null;
  clientName?: string | null;
  consigneeName?: string | null;
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  entryStation?: string | null;
  clearanceStation?: string | null;
  clearanceStationOther?: string | null;
  cfsOrPort?: string | null;
  gateInDate?: Date | string | null;
  dischargeDate?: Date | string | null;
  issued?: boolean | null;
  containers: { number: string; gatedInDate?: Date | string | null; dischargeDate?: Date | string | null }[];
  fieldLoadings: FieldSearchLoading[];
};

export type FieldSearchView = {
  tab: FieldLoadingTab;
  q: string;
  client: string;
  yard: string;
  missing: "" | "do" | "entry";
  shownBlNumbers: string[];
  shownContainers: string[];
};

export type FieldSearchLink = { href: string; label: string };

export type FieldSearchNotice = {
  tone: "found" | "missing";
  red: boolean;
  lines: string[];
  links: FieldSearchLink[];
};

export type FieldContainerStage = {
  number: string;
  stage: "pending" | "gateout" | "delivered";
  gateOutAt: string | null;
};

const TAB_LABEL: Record<FieldLoadingTab, string> = {
  awaiting: "Awaiting D.O. or Entry",
  pending: "Pending Loading",
  gateout: "Awaiting Gate Out",
  delivered: "Delivered",
};

const STAGE_ORDER: Array<"pending" | "gateout" | "delivered"> = ["pending", "gateout", "delivered"];

/** Letters and digits only, ignoring case and spaces, same as the rest of office search. */
export function fieldCodeKey(value: string | null | undefined): string {
  return compactCode(value || "");
}

/** A typed BL or container number. Names without digits stay ordinary list search. */
export function looksLikeFieldCode(query: string): boolean {
  const key = fieldCodeKey(query);
  return key.length >= 3 && /\d/.test(key);
}

export function fieldCodeMatches(stored: string | null | undefined, query: string): boolean {
  const needle = fieldCodeKey(query);
  if (!needle) return false;
  return fieldCodeKey(stored).includes(needle);
}

export function fieldSearchHref(tab: FieldLoadingTab, blNumber: string): string {
  const params = new URLSearchParams();
  if (tab !== "pending") params.set("tab", tab);
  params.set("q", displayBlNumber(blNumber));
  return `/field-loading?${params.toString()}`;
}

function factsOf(record: FieldSearchRecord) {
  return {
    entryStatus: record.entryStatus,
    officeEntryNumber: record.officeEntryNumber,
    issued: record.issued,
    gateInDate: record.gateInDate,
    dischargeDate: record.dischargeDate,
    containers: record.containers,
  };
}

function clientOf(record: FieldSearchRecord): string {
  return fieldClientName({
    officeClient: record.officeClient,
    officeClientOther: record.officeClientOther,
    clientName: record.clientName,
    consigneeName: record.consigneeName,
  });
}

function titled(client: string, blNumber: string): string {
  return client && client !== "—" ? `${client} BL ${blNumber}` : `BL ${blNumber}`;
}

/** Same missing-piece rules as Awaiting D.O. or Entry. Both lines when both are missing. */
export function fieldSearchMissingLines(record: FieldSearchRecord): string[] {
  const blNumber = displayBlNumber(record.blNumber);
  const facts = factsOf(record);
  const lines: string[] = [];
  if (!doIssuedOnDeliveryTab(facts)) lines.push(`BL ${blNumber} does not have D.O issued yet`);
  if (!entryRegistered(facts)) lines.push(`BL ${blNumber} does not have entry registered`);
  return lines;
}

function latestGateOut(record: FieldSearchRecord): string | null {
  const dates = record.fieldLoadings.flatMap((loading) => [
    isoDate(loading.gateOutAt ?? null),
    ...loading.lines.map((line) => isoDate(line.gateOutAt ?? null)),
  ]).filter((value): value is string => Boolean(value)).sort();
  return dates[dates.length - 1] || null;
}

/** Each recorded container, or one loose-cargo load, with the Field Loading stage it sits in. */
export function fieldContainerStages(record: FieldSearchRecord): FieldContainerStage[] {
  const numbers = record.containers.map((container) => container.number);
  const planned = new Map<string, { gated: boolean; at: string | null }>();
  for (const loading of record.fieldLoadings) {
    const pack = fieldLoadPack(loading);
    if (pack.legacy) {
      const at = isoDate(loading.gateOutAt ?? null);
      for (const number of numbers.length ? numbers : [""]) {
        planned.set(containerKey(number), { gated: pack.gatedOut, at });
      }
      continue;
    }
    for (const line of loading.lines) {
      const gated = Boolean(line.gateOutAt) || Boolean(loading.gateOutAt);
      planned.set(containerKey(line.containerNumber), {
        gated,
        at: isoDate(line.gateOutAt || loading.gateOutAt || null),
      });
    }
  }
  const units = numbers.length ? numbers : [""];
  return units.map((number) => {
    const hit = planned.get(containerKey(number));
    if (!hit) return { number, stage: "pending" as const, gateOutAt: null };
    if (hit.gated) return { number, stage: "delivered" as const, gateOutAt: hit.at };
    return { number, stage: "gateout" as const, gateOutAt: null };
  });
}

function stageCounts(stages: FieldContainerStage[]): Record<"pending" | "gateout" | "delivered", number> {
  return {
    pending: stages.filter((item) => item.stage === "pending").length,
    gateout: stages.filter((item) => item.stage === "gateout").length,
    delivered: stages.filter((item) => item.stage === "delivered").length,
  };
}

function countLabel(stage: "pending" | "gateout" | "delivered", count: number): string {
  const noun = count === 1 ? "container" : "containers";
  if (stage === "pending") return `${count} ${noun} pending loading`;
  if (stage === "gateout") return `${count} ${noun} awaiting Gate Out`;
  return `${count} delivered`;
}

function recordMatchesQuery(record: FieldSearchRecord, query: string): boolean {
  if (fieldCodeMatches(record.blNumber, query)) return true;
  return record.containers.some((container) => fieldCodeMatches(container.number, query));
}

function exactMatch(record: FieldSearchRecord, query: string): boolean {
  const needle = fieldCodeKey(query);
  if (!needle) return false;
  if (fieldCodeKey(record.blNumber) === needle) return true;
  return record.containers.some((container) => fieldCodeKey(container.number) === needle);
}

/** Prefer an exact BL or container hit. Otherwise keep every partial match, shortest BL first. */
export function pickFieldSearchRecords(records: FieldSearchRecord[], query: string): FieldSearchRecord[] {
  const matched = records.filter((record) => recordMatchesQuery(record, query));
  const exact = matched.filter((record) => exactMatch(record, query));
  const chosen = exact.length ? exact : matched;
  return [...chosen].sort((left, right) => left.blNumber.length - right.blNumber.length || left.blNumber.localeCompare(right.blNumber));
}

function shownOnView(record: FieldSearchRecord, view: FieldSearchView): boolean {
  const bl = fieldCodeKey(record.blNumber);
  if (view.shownBlNumbers.some((value) => fieldCodeKey(value) === bl)) return true;
  return record.containers.some((container) => view.shownContainers.some((value) => fieldCodeKey(value) === fieldCodeKey(container.number)));
}

function currentStage(record: FieldSearchRecord): FieldSearchStage {
  if (fieldSearchMissingLines(record).length) return "awaiting";
  const stages = fieldContainerStages(record);
  const counts = stageCounts(stages);
  if (counts.pending) return "pending";
  if (counts.gateout) return "gateout";
  return "delivered";
}

function filterPlace(record: FieldSearchRecord, view: FieldSearchView): string {
  const bits: string[] = [];
  const client = clientOf(record);
  const place = fieldClearancePlace(record);
  if (view.client && client !== view.client) bits.push(`client ${client}`);
  if (view.yard && view.yard !== "all" && place.key !== view.yard) bits.push(place.label);
  if (view.tab === "awaiting" && view.missing) {
    const missing = fieldSearchMissingLines(record);
    const wantsDo = view.missing === "do";
    const hasDo = missing.some((line) => line.includes("D.O issued"));
    const hasEntry = missing.some((line) => line.includes("entry registered"));
    if (wantsDo && !hasDo) bits.push("the Entry missing list");
    if (!wantsDo && !hasEntry) bits.push("the D.O. missing list");
  }
  return bits.join(", ");
}

function stageSentence(record: FieldSearchRecord, stage: FieldSearchStage): string {
  const blNumber = displayBlNumber(record.blNumber);
  const title = titled(clientOf(record), blNumber);
  if (stage === "gateout") return `${title} is already processed and awaiting Gate Out confirmation`;
  if (stage === "pending") return `${title} is ready and pending loading`;
  if (stage === "delivered") {
    const when = latestGateOut(record);
    return when ? `${title} has already been delivered (gate out confirmed ${formatDisplayDate(when)})` : `${title} has already been delivered`;
  }
  return fieldSearchMissingLines(record)[0] || `${title} is waiting on Awaiting D.O. or Entry`;
}

function tabLink(tab: FieldLoadingTab, blNumber: string): FieldSearchLink {
  return { href: fieldSearchHref(tab, blNumber), label: `Open ${TAB_LABEL[tab]}` };
}

function noticeForRecord(record: FieldSearchRecord, view: FieldSearchView): FieldSearchNotice | null {
  const blNumber = displayBlNumber(record.blNumber);
  const missing = fieldSearchMissingLines(record);
  const visible = shownOnView(record, view);
  const client = clientOf(record);
  const title = titled(client, blNumber);

  if (missing.length) {
    if (view.tab === "awaiting" && visible) return null;
    if (view.tab === "awaiting" && !visible) {
      const where = filterPlace(record, view);
      if (where) {
        return {
          tone: "found",
          red: false,
          lines: [`${title} is waiting on Awaiting D.O. or Entry under ${where}`],
          links: [tabLink("awaiting", blNumber)],
        };
      }
    }
    return {
      tone: "missing",
      red: true,
      lines: missing,
      links: view.tab === "awaiting" ? [] : [tabLink("awaiting", blNumber)],
    };
  }

  const stages = fieldContainerStages(record);
  const counts = stageCounts(stages);
  const mixed = STAGE_ORDER.filter((stage) => counts[stage] > 0).length > 1;
  if (mixed) {
    const summary = STAGE_ORDER.filter((stage) => counts[stage] > 0).map((stage) => countLabel(stage, counts[stage])).join(", ");
    const links = STAGE_ORDER.filter((stage) => counts[stage] > 0 && stage !== view.tab).map((stage) => tabLink(stage, blNumber));
    return {
      tone: "found",
      red: false,
      lines: [`${title}: ${summary}`],
      links,
    };
  }

  const stage = currentStage(record);
  const tab = stage === "awaiting" ? "awaiting" : stage;
  if (view.tab === tab && visible) return null;
  if (view.tab === tab && !visible) {
    const where = filterPlace(record, view);
    const sentence = stageSentence(record, stage);
    return {
      tone: "found",
      red: false,
      lines: [where ? `${sentence} under ${where}` : sentence],
      links: [tabLink(tab, blNumber)],
    };
  }
  return {
    tone: "found",
    red: false,
    lines: [stageSentence(record, stage)],
    links: [tabLink(tab, blNumber)],
  };
}

/**
 * Inline Field Loading search notice. Null when the current tab already shows the file,
 * or when the query is not a BL or container number.
 */
export function fieldSearchNotices(query: string, records: FieldSearchRecord[], view: FieldSearchView): FieldSearchNotice[] {
  const q = query.trim();
  if (!q) return [];
  const picked = pickFieldSearchRecords(records, q);
  if (!picked.length) {
    if (!looksLikeFieldCode(q)) return [];
    return [{
      tone: "missing",
      red: true,
      lines: [`BL ${q} was not found in the system`],
      links: [],
    }];
  }
  return picked.map((record) => noticeForRecord(record, view)).filter((notice): notice is FieldSearchNotice => Boolean(notice)).slice(0, 5);
}
