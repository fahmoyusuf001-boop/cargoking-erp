import { describe, expect, it } from "vitest";
import {
  DEFAULT_STEP_RULES,
  deliveryClock,
  inferActors,
  rulesFromFields,
  scoreDo,
  slowestTen,
  summarisePerformance,
  workingMs,
} from "../src/lib/do-performance";

const at = (iso: string) => new Date(iso);

describe("delivery order performance", () => {
  it("counts only Monday to Friday office hours in Nairobi", () => {
    const friday1600 = at("2026-12-11T13:00:00.000Z");
    const monday0900 = at("2026-12-14T06:00:00.000Z");
    expect(workingMs(friday1600, monday0900)).toBe(2 * 60 * 60 * 1000);
    expect(workingMs(monday0900, friday1600)).toBe(0);
  });

  it("seeds Najma at 30 minutes and keeps the other owners editable defaults", () => {
    const accounts = DEFAULT_STEP_RULES.find((rule) => rule.key === "accountsApproved");
    const pop = DEFAULT_STEP_RULES.find((rule) => rule.key === "pop");
    const paid = DEFAULT_STEP_RULES.find((rule) => rule.key === "doPaid");
    const lodged = DEFAULT_STEP_RULES.find((rule) => rule.key === "lodged");
    const issued = DEFAULT_STEP_RULES.find((rule) => rule.key === "issued");
    expect(accounts).toMatchObject({ targetMinutes: 30, owners: ["Najma"], role: "Accounts" });
    expect(pop).toMatchObject({ targetMinutes: 120, owners: ["Anzal"], role: "DO team" });
    expect(paid).toMatchObject({ owners: ["Maryam"], role: "Accountant" });
    expect(lodged).toMatchObject({ owners: ["Qadarow", "Abdul Aziz"], role: "Field team" });
    expect(issued).toMatchObject({ owners: ["Zayyana"], backup: "Halima", role: "Head of DO team" });
    expect(DEFAULT_STEP_RULES.find((rule) => rule.key === "received")?.targetMinutes).toBeNull();
  });

  it("scores the Summer file from the saved timestamps and names the slowest step", () => {
    const score = scoreDo(deliveryClock({
      id: "summer",
      blNumber: "142604414717",
      client: "SUMMER",
      consignee: "KILIMA LIVING",
      issued: true,
      receivedAt: at("2026-11-29T12:00:00.000Z"),
      etaAt: at("2026-12-07T12:00:00.000Z"),
      dischargeAt: at("2026-12-10T12:00:00.000Z"),
      gateAt: at("2026-12-10T12:00:00.000Z"),
      popAt: at("2026-12-11T17:26:07.469Z"),
      popBy: "mariya",
      requestedAt: at("2026-12-11T17:02:21.326Z"),
      requestedBy: "Khalif.Anis",
      approvedAt: at("2026-12-11T17:25:25.996Z"),
      approvedBy: "mariya",
      paidAt: at("2026-12-11T20:25:00.000Z"),
      paidBy: "mariya",
      lodgedAt: at("2026-12-11T17:28:43.157Z"),
      lodgedBy: "mariya",
      telexAt: at("2026-12-11T17:29:05.352Z"),
      telexBy: "Yusuf Hajj",
      issuedAt: at("2026-12-13T16:31:19.606Z"),
      issuedBy: "Yusuf Hajj",
      actors: inferActors([
        { summary: "Created 142604414717. Dangerous cargo confirmed", userName: "ALICE MUYE" },
        { summary: "Uploaded cargoking-vessel.pdf to do:pop (v1)", userName: "mariya" },
        { summary: "DO payment requested, USD 570.4", userName: "Khalif.Anis" },
        { summary: "Approved DO payment. File is on statements and empty return.", userName: "mariya" },
        { summary: "DO Paid by mariya. Requested USD 570.4.", userName: "mariya" },
        { summary: "Telex Released ticked", userName: "mariya" },
      ]),
    }), DEFAULT_STEP_RULES, at("2026-12-13T16:40:00.000Z"));

    const step = (key: string) => score.steps.find((item) => item.key === key)!;
    expect(step("discharge").missing).toBe(false);
    expect(step("discharge").dateOnly).toBe(true);
    expect(step("received").by).toBe("ALICE MUYE");
    expect(step("pop").by).toBe("mariya");
    expect(step("telex").by).toBe("Yusuf Hajj");
    expect(step("paymentRequested").outOfOrder).toBe(true);
    expect(step("lodged").outOfOrder).toBe(true);
    expect(step("accountsApproved").onTime).toBe(true);
    expect(step("pop").tone).toBe("red");
    expect(step("pop").slowest).toBe(true);
    expect(score.slowest?.ownerLabel).toBe("Anzal");
    expect(score.score).toBe(50);
    expect(score.tone).toBe("red");
    expect(score.onTimeCount).toBe(4);
    expect(score.measuredCount).toBe(8);
    expect(score.stuck).toBeNull();

    const summary = summarisePerformance([score], "This month");
    expect(summary.coaching).toContain("POP attached");
    expect(summary.coaching).toContain("Owner: Anzal");
    expect(summary.coaching).toContain("4 of 8");
    expect(summary.issuedCount).toBe(1);
    expect(summary.slowestStep?.key).toBe("pop");
  });

  it("shows the live step an in-progress file is stuck on", () => {
    const now = at("2026-12-13T18:00:00.000Z");
    const score = scoreDo(deliveryClock({
      id: "open",
      blNumber: "OPEN1",
      client: "KAISH",
      consignee: "Test",
      issued: false,
      paidAt: at("2026-12-13T12:00:00.000Z"),
      paidBy: "mariya",
    }), DEFAULT_STEP_RULES, now);
    expect(score.stuck?.key).toBe("lodged");
    expect(score.stuck?.ownerLabel).toContain("Qadarow");
    expect(score.stuck?.ownerLabel).toContain("Abdul Aziz");
  });

  it("keeps the ten longest files and reorders them", () => {
    const files = Array.from({ length: 12 }, (_, index) => scoreDo(deliveryClock({
      id: `f${index}`,
      blNumber: `BL${String(index).padStart(2, "0")}`,
      client: index % 2 ? "SUMMER" : "KAISH",
      consignee: "C",
      issued: true,
      receivedAt: at("2026-12-01T12:00:00.000Z"),
      issuedAt: at(`2026-12-${String(2 + index).padStart(2, "0")}T12:00:00.000Z`),
      issuedBy: "Yusuf Hajj",
    }), DEFAULT_STEP_RULES));
    const longest = slowestTen(files, "time", "desc");
    expect(longest).toHaveLength(10);
    expect(longest[0].totalCalendarMs).toBeGreaterThanOrEqual(longest[1].totalCalendarMs ?? 0);
    const byClient = slowestTen(files, "client", "asc");
    expect(byClient.map((file) => file.client).slice(0, 5).every((client) => client === "KAISH" || client === "SUMMER")).toBe(true);
  });

  it("keeps a delivery order card when a date is missing or nonsense", () => {
    const score = scoreDo(deliveryClock({
      id: "bad-date",
      blNumber: "142604414717",
      client: "SUMMER",
      consignee: "KILIMA LIVING",
      issued: true,
      paidAt: new Date("nope"),
      issuedAt: undefined,
      receivedAt: null,
    }), DEFAULT_STEP_RULES);
    expect(score.blNumber).toBe("142604414717");
    expect(score.steps.find((step) => step.key === "doPaid")?.missing).toBe(true);
    expect(score.steps.find((step) => step.key === "issued")?.missing).toBe(true);
    expect(score.score).toBeNull();
  });

  it("rejects a step with no owner", () => {
    const fields: Record<string, string> = {};
    for (const rule of DEFAULT_STEP_RULES) {
      fields[`role_${rule.key}`] = rule.role;
      fields[`owners_${rule.key}`] = rule.owners.join(", ");
      fields[`backup_${rule.key}`] = rule.backup;
      if (rule.targetMinutes != null) {
        fields[`hours_${rule.key}`] = String(Math.floor(rule.targetMinutes / 60));
        fields[`minutes_${rule.key}`] = String(rule.targetMinutes % 60);
      }
    }
    fields.owners_pop = "";
    const parsed = rulesFromFields(fields);
    expect("error" in parsed && parsed.error).toMatch(/POP attached/);
  });
});
