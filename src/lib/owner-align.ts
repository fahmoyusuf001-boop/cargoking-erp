import { nearDuplicateReason } from "@/lib/owner-name";
import { fleetClass } from "@/lib/truck-owner-lock";
import { canonicalOwnerCompanyName, ownerKey, storeOwnerName } from "@/lib/transport";

export type AlignNameStat = {
  name: string;
  uses: number;
  phones?: string[];
};

export type SimilarNameGroup = {
  key: string;
  names: string[];
  suggested: string;
  reasons: string[];
  discounts?: { id: string; companyName: string; discountPerLitre: number; cycleStart: string }[];
};

function compactKey(name: string): string {
  return ownerKey(name).replace(/\s+/g, "");
}

function labelParts(name: string): string[] {
  return storeOwnerName(name)
    .split(/[\/()]+/)
    .map((part) => ownerKey(part))
    .filter((part) => part.length >= 3);
}

function isSubsequence(short: string, longer: string): boolean {
  let index = 0;
  for (const letter of longer) {
    if (letter === short[index]) index += 1;
    if (index === short.length) return true;
  }
  return false;
}

function abbreviatedName(left: string, right: string): boolean {
  const a = ownerKey(left);
  const b = ownerKey(right);
  if (a.includes(" ") || b.includes(" ")) return false;
  const short = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  return short.length >= 4 && longer.length - short.length <= 6 && short.slice(0, 3) === longer.slice(0, 3) && isSubsequence(short, longer);
}

function firstWordGroup(left: string, right: string): boolean {
  const a = ownerKey(left);
  const b = ownerKey(right);
  const short = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (!short || short.includes(" ") || short.length < 4) return false;
  return longer.startsWith(`${short} `);
}

function partMatchesName(part: string, name: string): boolean {
  const key = ownerKey(name);
  const compact = compactKey(name);
  const partCompact = part.replace(/\s+/g, "");
  return key === part || compact === partCompact || key.startsWith(`${part} `) || part.startsWith(`${key} `) || (key.length >= 4 && partCompact.startsWith(compact)) || (partCompact.length >= 4 && compact.startsWith(partCompact));
}

function combinedContains(left: string, right: string): boolean {
  const leftCombined = /[\/()]/.test(left);
  const rightCombined = /[\/()]/.test(right);
  if (!leftCombined && !rightCombined) return false;
  const fleetPart = (part: string) => part === "nexus" || part.includes("cargoking") || part === "cking";
  if (leftCombined && labelParts(left).some((part) => !fleetPart(part) && partMatchesName(part, right))) return true;
  if (rightCombined && labelParts(right).some((part) => !fleetPart(part) && partMatchesName(part, left))) return true;
  return false;
}

function sharedPhone(left: AlignNameStat, right: AlignNameStat): boolean {
  const phones = new Set((left.phones || []).map((phone) => phone.replace(/\D/g, "")).filter((phone) => phone.length >= 9));
  return (right.phones || []).some((phone) => phones.has(phone.replace(/\D/g, "")));
}

function pairReason(left: AlignNameStat, right: AlignNameStat): string | null {
  if (ownerKey(left.name) && ownerKey(left.name) === ownerKey(right.name)) return "Same name apart from capitals, spacing, or punctuation.";
  if (compactKey(left.name) && compactKey(left.name) === compactKey(right.name)) return "Same name apart from spacing.";
  const fleetLeft = fleetClass(left.name);
  const fleetRight = fleetClass(right.name);
  if (fleetLeft !== "OTHER" && fleetLeft === fleetRight) return fleetLeft === "CARGOKING" ? "Cargoking spelling." : "Nexus spelling.";
  if (nearDuplicateReason(left.name, right.name)) return "Spelling or truncation.";
  const leftTokens = ownerKey(left.name).split(" ").filter(Boolean);
  const rightTokens = ownerKey(right.name).split(" ").filter(Boolean);
  if (leftTokens.length === rightTokens.length && leftTokens.length > 1 && leftTokens.slice(1).join(" ") === rightTokens.slice(1).join(" ") && leftTokens[0].length >= 3 && rightTokens[0].length >= 3 && leftTokens[0] !== rightTokens[0]) {
    const distance = Math.abs(leftTokens[0].length - rightTokens[0].length) + [...leftTokens[0]].filter((letter, index) => letter !== rightTokens[0][index]).length;
    if (distance <= 2) return "Spelling or truncation.";
  }
  if (firstWordGroup(left.name, right.name)) return "One name is the first word of the fuller name.";
  if (combinedContains(left.name, right.name)) return "A combined label contains the other name.";
  if (sharedPhone(left, right) && (firstWordGroup(left.name, right.name) || nearDuplicateReason(left.name, right.name) || abbreviatedName(left.name, right.name))) return "Same owner phone.";
  const short = ownerKey(left.name).length <= ownerKey(right.name).length ? ownerKey(left.name) : ownerKey(right.name);
  const longer = ownerKey(left.name).length <= ownerKey(right.name).length ? ownerKey(right.name) : ownerKey(left.name);
  if (!short.includes(" ") && short.length >= 4 && longer.startsWith(short) && !longer.startsWith(`${short} `)) return "Shortened form of the other name.";
  if (abbreviatedName(left.name, right.name)) return "Shortened form of the other name.";
  const leftWords = ownerKey(left.name).split(" ").filter(Boolean);
  const rightWords = ownerKey(right.name).split(" ").filter(Boolean);
  const sharedWord = leftWords.some((word) => word.length >= 3 && rightWords.includes(word));
  if ((/[\/()]/.test(left.name) || /[\/()]/.test(right.name)) && sharedWord && leftWords.some((word) => rightWords.some((other) => word !== other && abbreviatedName(word, other)))) return "Shortened form of the other name.";
  if (leftTokens.length === rightTokens.length && leftTokens.length > 1 && leftTokens.slice(1).join(" ") === rightTokens.slice(1).join(" ")) {
    const a = leftTokens[0];
    const b = rightTokens[0];
    const shorter = a.length <= b.length ? a : b;
    const longerToken = a.length <= b.length ? b : a;
    if (shorter.length >= 4 && longerToken.startsWith(shorter)) return "Shortened form of the other name.";
  }
  return null;
}

/** Tidy slash spacing and drop a repeated part such as SWALEH in SWALEH TRANSPORTERS/SWALEH. */
export function tidyAlignedName(name: string): string {
  const stored = canonicalOwnerCompanyName(name).replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ").trim();
  const parts = stored.split("/").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return stored;
  const kept = parts.filter((part) => !parts.some((other) => other !== part && ownerKey(other).startsWith(`${ownerKey(part)} `)));
  return (kept.length ? kept : parts).join("/");
}

function shortenedOf(shortName: string, fullName: string): boolean {
  const short = ownerKey(shortName);
  const full = ownerKey(fullName);
  if (!short || !full || short === full || short.includes(" ") || short.length >= full.length) return false;
  if (full.startsWith(short)) return true;
  return abbreviatedName(shortName, fullName);
}

export function suggestAlignedName(stats: AlignNameStat[]): string {
  if (stats.some((row) => fleetClass(row.name) === "CARGOKING")) return "CARGOKING EXPRESS LTD";
  if (stats.some((row) => fleetClass(row.name) === "NEXUS")) return "NEXUS";
  const ranked = [...stats].sort((left, right) => {
    const leftName = tidyAlignedName(left.name);
    const rightName = tidyAlignedName(right.name);
    const leftFuller = shortenedOf(leftName, rightName) ? 1 : 0;
    const rightFuller = shortenedOf(rightName, leftName) ? 1 : 0;
    const leftWords = ownerKey(leftName).split(" ").filter(Boolean).length;
    const rightWords = ownerKey(rightName).split(" ").filter(Boolean).length;
    const leftCombined = /[\/()]/.test(leftName) ? 1 : 0;
    const rightCombined = /[\/()]/.test(rightName) ? 1 : 0;
    return leftFuller - rightFuller
      || rightWords - leftWords
      || leftCombined - rightCombined
      || right.uses - left.uses
      || rightName.length - leftName.length
      || leftName.localeCompare(rightName);
  });
  return tidyAlignedName(ranked[0]?.name || "");
}

export function oneWordAlignedName(name: string): boolean {
  return ownerKey(name).split(" ").filter(Boolean).length < 2;
}

export function buildSimilarNameGroups(stats: AlignNameStat[], dismissed: Iterable<string> = []): SimilarNameGroup[] {
  const unique = new Map<string, AlignNameStat>();
  for (const row of stats) {
    const spelling = storeOwnerName(row.name);
    if (!ownerKey(spelling)) continue;
    const current = unique.get(spelling);
    if (!current) unique.set(spelling, { name: spelling, uses: row.uses, phones: [...(row.phones || [])] });
    else {
      current.uses += row.uses;
      current.phones = [...new Set([...(current.phones || []), ...(row.phones || [])])];
    }
  }
  const rows = [...unique.values()];
  const parent = rows.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  const reasons = new Map<number, Set<string>>();
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      const reason = pairReason(rows[i], rows[j]);
      if (!reason) continue;
      const a = find(i);
      const b = find(j);
      parent[b] = a;
      const set = reasons.get(a) || reasons.get(b) || new Set<string>();
      set.add(reason);
      reasons.set(a, set);
    }
  }
  const grouped = new Map<number, AlignNameStat[]>();
  rows.forEach((row, index) => {
    const root = find(index);
    const list = grouped.get(root) || [];
    list.push(row);
    grouped.set(root, list);
  });
  const hidden = new Set(dismissed);
  return [...grouped.entries()]
    .filter(([, members]) => members.length > 1)
    .map(([root, members]) => {
      const names = members.map((row) => row.name).sort((a, b) => a.localeCompare(b));
      return {
        key: names.map((name) => ownerKey(name)).sort().join("|"),
        names,
        suggested: suggestAlignedName(members),
        reasons: [...(reasons.get(root) || [])],
      };
    })
    .filter((group) => !hidden.has(group.key))
    .sort((a, b) => b.names.length - a.names.length || a.suggested.localeCompare(b.suggested));
}
