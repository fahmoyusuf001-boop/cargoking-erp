import { describe, expect, it } from "vitest";
import { comparisonFromDutyJob } from "../src/lib/acd-compare";
import { categoryBenchmark, mergeBenchmark, parseUsdPerKg, undervaluationAdvisory } from "../src/lib/price-advisory";

describe("price advisory", () => {
  it("writes a plain-English warning when rail steel is declared well below the usual range", () => {
    const benchmark = categoryBenchmark("RAIL STEEL", "73021000");
    const text = undervaluationAdvisory({
      description: "Rail steel",
      declaredPerKg: 0.48,
      estimated: true,
      benchmark: benchmark!,
    });
    expect(text).toMatch(/Heads up/);
    expect(text).toMatch(/\$0\.75/);
    expect(text).toMatch(/\$0\.48\/kg/);
    expect(text).toMatch(/estimated without an invoice/);
  });

  it("uses an online range when the live lookup found prices, and falls back when it did not", () => {
    const online = { low: 0.8, high: 1.1, source: "online", hits: [{ title: "Rail price", url: "https://example.com/rail", snippet: "USD 0.80/kg", low: 0.8, high: 1.1 }] };
    const merged = mergeBenchmark([online, categoryBenchmark("RAIL STEEL", "73021000")]);
    expect(merged.source).toContain("online");
    expect(undervaluationAdvisory({ description: "Rail steel", declaredPerKg: 0.48, benchmark: merged })).toMatch(/usually more expensive|Heads up|undervalued/);

    const fallback = mergeBenchmark([null, null, categoryBenchmark("RAIL STEEL", "73021000")]);
    expect(fallback.source).toBe("HS category reference");
    expect(undervaluationAdvisory({ description: "Rail steel", declaredPerKg: 0.9, benchmark: fallback })).toBe("");
  });

  it("reads a USD per kg price out of a public snippet", () => {
    expect(parseUsdPerKg("Mill offer USD 0.82 per kg FOB")).toEqual({ low: 0.82, high: 0.82 });
    expect(parseUsdPerKg("about $780/t")).toEqual({ low: 0.78, high: 0.78 });
  });

  it("saves an estimated duty job when no customer invoice FOB was provided", () => {
    const row = comparisonFromDutyJob({
      id: "JOB-EST",
      header: { consignee: "APO STEEL", bl: "EST", containers: "1X20FT" },
      lines: [{ desc: "RAIL STEEL", hs: "73021000", gw: 1000, fob: 480, duty: 0 }],
    });
    expect(row?.estimated).toBe(true);
    expect(row?.originalFobUsd).toBeNull();
    expect(row?.acdFobUsd).toBe(480);
    expect(row?.flagReason).toMatch(/No invoice/);
  });
});
