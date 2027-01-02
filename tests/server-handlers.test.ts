import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      found.push(...walk(path));
    } else if (name.endsWith(".tsx")) found.push(path);
  }
  return found;
}

describe("server components", () => {
  it("does not put click or change handlers in a server component", () => {
    const bad = walk("src").filter((file) => {
      const text = readFileSync(file, "utf8");
      const client = text.includes('"use client"') || text.includes("'use client'");
      return !client && /\bon(Click|Change|Submit|Blur)\s*=/.test(text);
    });
    expect(bad).toEqual([]);
  });
});
