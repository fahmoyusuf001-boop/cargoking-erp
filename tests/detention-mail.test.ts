import { describe, expect, it } from "vitest";
import { buildDetentionDigest, detentionSlot, detentionSubject } from "../src/lib/detention-mail";
import type { DigestSource } from "../src/lib/detention-mail";

function row(partial: Partial<DigestSource> & Pick<DigestSource, "number">): DigestSource {
  return {
    id: partial.number,
    number: partial.number,
    size: partial.size || "40FT",
    client: partial.client || "KAISH",
    blNumber: partial.blNumber || "BL1",
    blId: partial.blId || "bl1",
    depot: partial.depot || "Mombasa",
    truck: partial.truck || "KAA 100A",
    driver: partial.driver || "Ali",
    loadingDate: partial.loadingDate === undefined ? "2026-12-01" : partial.loadingDate,
    guaranteeExpiry: partial.guaranteeExpiry === undefined ? "2026-12-20" : partial.guaranteeExpiry,
    dateReturned: partial.dateReturned || null,
    confirmedBy: partial.confirmedBy || null,
    dropConfirmed: partial.dropConfirmed || false,
    hasEir: partial.hasEir || false,
  };
}

describe("detention alert email", () => {
  it("sends only at 08:00 and 15:00 Nairobi", () => {
    expect(detentionSlot(new Date("2026-12-13T05:05:00.000Z"))).toBe("08");
    expect(detentionSlot(new Date("2026-12-13T12:10:00.000Z"))).toBe("15");
    expect(detentionSlot(new Date("2026-12-13T04:30:00.000Z"))).toBeNull();
    expect(detentionSlot(new Date("2026-12-13T15:00:00.000Z"))).toBeNull();
  });

  it("builds one digest for overdue containers and stays quiet when all are returned", () => {
    const open = buildDetentionDigest([row({ number: "MSKU1" }), row({ number: "MSCU2", size: "20FT", loadingDate: "2026-12-10" })], "2026-12-13", 7, "https://erp.cargokingexp.co.ke");
    expect(open.send).toBe(true);
    expect(open.detention).toHaveLength(1);
    expect(open.detention[0]).toMatchObject({ number: "MSKU1", days: 5, rate: 100, total: 500 });
    expect(open.subject).toBe(detentionSubject(1, 500));
    expect(open.detention[0].href).toBe("https://erp.cargokingexp.co.ke/bls/bl1");
    const returned = buildDetentionDigest([
      row({ number: "MSKU1", dateReturned: "2026-12-12", confirmedBy: "Empty", dropConfirmed: true, hasEir: true }),
    ], "2026-12-13", 7, "https://erp.cargokingexp.co.ke");
    expect(returned.send).toBe(false);
    expect(returned.detention).toHaveLength(0);
  });

  it("adds a guarantee that expires in 3 days or today only beside a detention", () => {
    const digest = buildDetentionDigest([
      row({ number: "MSKU1", guaranteeExpiry: "2026-12-13" }),
      row({ number: "MSCU2", size: "20FT", loadingDate: "2026-12-12", guaranteeExpiry: "2026-12-16", blId: "bl2" }),
    ], "2026-12-13", 7, "https://erp.cargokingexp.co.ke");
    expect(digest.send).toBe(true);
    expect(digest.guarantees.map((item) => item.number).sort()).toEqual(["MSCU2", "MSKU1"]);
    expect(digest.guarantees.find((item) => item.number === "MSKU1")?.daysLeft).toBe(0);
    expect(digest.guarantees.find((item) => item.number === "MSCU2")?.daysLeft).toBe(3);
  });
});
