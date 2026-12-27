export type PositionedText = {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] || 0;
}

/** Rebuild page text from PDF coordinates so columns stay apart. */
export function linesFromPositionedText(items: PositionedText[]): string[] {
  const usable = items.filter((item) => item.str && item.str.trim());
  if (!usable.length) return [];
  const heights = usable.map((item) => item.height || 8).filter((value) => value > 0);
  const yTol = Math.max(2.2, median(heights) * 0.45);
  const rows: PositionedText[][] = [];
  for (const item of [...usable].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find((candidate) => Math.abs(candidate[0].y - item.y) <= yTol);
    if (row) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => {
    const ordered = [...row].sort((a, b) => a.x - b.x);
    let line = "";
    let cursor = ordered[0].x;
    for (const item of ordered) {
      const gap = item.x - cursor;
      if (line && gap > 1.2) {
        const spaces = Math.max(1, Math.min(12, Math.round(gap / 4)));
        line += " ".repeat(spaces);
      } else if (line && !/\s$/.test(line) && !/^\s/.test(item.str)) {
        line += " ";
      }
      line += item.str;
      cursor = item.x + Math.max(item.width, item.str.length * 3.2);
    }
    return line.replace(/[ \t]+$/g, "");
  }).filter((line) => line.trim());
}

export function textFromPositionedPages(pages: PositionedText[][]): string {
  return pages.map((page) => linesFromPositionedText(page).join("\n")).filter(Boolean).join("\n\n");
}
