import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { discussRegroup } from "../src/lib/duty/packing-regroup";

describe("packing regroup timeouts and skip-warning cleanup", () => {
  it("aborts a stalled Discuss First call and returns the built-in answer", async () => {
    const hanging = (() => new Promise(() => undefined)) as typeof fetch;
    const started = Date.now();
    const chat = await discussRegroup({
      message: "why is CBM 58.34?",
      lines: [{ id: "g1", desc: "Filling machine", descCn: "", hs: "", hsHint: "", ctns: 35, qty: 35, cbm: 35.36, kg: 8617, fob: 0, members: ["Filling machine"], unnamedCartons: 0, sourceRows: [16] }],
      env: { XAI_API_KEY: "test-xai-key", PACKING_AI_TIMEOUT_MS: "40", PACKING_AI_BUDGET_MS: "80" },
      fetchImpl: hanging,
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(chat.source).toBe("fallback");
    expect(chat.fallbackReason).toMatch(/timed out/i);
    expect(chat.reply.length).toBeGreaterThan(10);
  });

  it("stops the Duty Calculator spinner with a client timeout and clears the skipped-row warning after regroup", () => {
    const js = readFileSync("vendor/dutycalc/app/dutycalc/static/regroup.js", "utf8");
    expect(js).toContain("CLIENT_TIMEOUT_MS = 65000");
    expect(js).toContain("AbortController");
    expect(js).toContain("timed out");
    expect(js).toContain("hideImportCheck()");
    expect(js).toContain("let regroupBusy = false");
    expect(js).toContain("if (regroupBusy)");
    expect(js).toContain("setRegroupButtons(true)");
    expect(js).toMatch(/catch \(error\) \{\s*if \(statusEl\(\)\) statusEl\(\)\.textContent = error\.message/);
  });
});
