export type Colour = "red" | "amber" | "green";

export function viewerUrgency(input: {
  missingCount: number;
  freeDaysLeft: number | null;
  entryOverdue: boolean;
  guaranteeDaysLeft: number | null;
  invoiceOverdue: boolean;
  guaranteeRedDays?: number;
}): { colour: Colour } {
  const redDays = input.guaranteeRedDays ?? 2;
  const red =
    (input.freeDaysLeft != null && input.freeDaysLeft <= 1) ||
    input.entryOverdue ||
    (input.guaranteeDaysLeft != null && input.guaranteeDaysLeft <= redDays) ||
    input.invoiceOverdue;
  if (red) return { colour: "red" };
  if (input.missingCount > 0) return { colour: "amber" };
  return { colour: "green" };
}

export function compareUrgency(
  a: { colour: Colour; deadline: string | null; missingCount: number; blNumber: string },
  b: { colour: Colour; deadline: string | null; missingCount: number; blNumber: string },
): number {
  const rank = { red: 0, amber: 1, green: 2 };
  if (rank[a.colour] !== rank[b.colour]) return rank[a.colour] - rank[b.colour];
  if (a.colour === "red") return (a.deadline ?? "9999-99-99").localeCompare(b.deadline ?? "9999-99-99");
  if (a.colour === "amber") return b.missingCount - a.missingCount;
  return a.blNumber.localeCompare(b.blNumber);
}
