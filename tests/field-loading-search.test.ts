import { describe, expect, it } from "vitest";
import { fieldRowMatches } from "@/lib/field-loading";
import {
  fieldCodeKey,
  fieldCodeMatches,
  fieldContainerStages,
  fieldSearchHref,
  fieldSearchMissingLines,
  fieldSearchNotices,
  looksLikeFieldCode,
  pickFieldSearchRecords,
  type FieldSearchRecord,
  type FieldSearchView,
} from "@/lib/field-loading-search";

const board = {
  gateInDate: new Date("2026-12-01T12:00:00.000Z"),
  dischargeDate: new Date("2026-12-01T12:00:00.000Z"),
};

function record(over: Partial<FieldSearchRecord> = {}): FieldSearchRecord {
  return {
    id: "bl1",
    blNumber: "LYBO60106200",
    officeClient: "OTHER",
    officeClientOther: "Ginger",
    clientName: "Ginger",
    consigneeName: "Ginger Foods",
    entryStatus: "REGISTERED",
    officeEntryNumber: "26NBO100",
    entryStation: "MCT",
    clearanceStation: "MCT",
    ...board,
    issued: true,
    containers: [{ number: "TEMU6010620", ...board }],
    fieldLoadings: [],
    ...over,
  };
}

function view(over: Partial<FieldSearchView> = {}): FieldSearchView {
  return {
    tab: "pending",
    q: "LYBO60106200",
    client: "",
    yard: "",
    missing: "",
    shownBlNumbers: [],
    shownContainers: [],
    ...over,
  };
}

describe("field loading search codes", () => {
  it("ignores case and spaces, and treats a digit string as a BL or container", () => {
    expect(fieldCodeKey(" lybo 60106200 ")).toBe("LYBO60106200");
    expect(fieldCodeMatches("LYBO60106200", "lybo 60106200")).toBe(true);
    expect(fieldCodeMatches("TEMU6010620", "6010620")).toBe(true);
    expect(looksLikeFieldCode("LYBO60106200")).toBe(true);
    expect(looksLikeFieldCode("Ginger Foods")).toBe(false);
    expect(fieldRowMatches({
      blNumber: "LYBO60106200",
      client: "OTHER: Ginger",
      consignee: "Ginger Foods",
      entryNumber: "",
      containerText: "1 · TEMU6010620",
      shippingLine: "",
      loadedByName: "",
      trucks: "",
      confirmedByName: "",
      notes: "",
      followUps: [],
    }, "lybo 60106200", "")).toBe(true);
  });

  it("prefers an exact BL over a partial neighbour", () => {
    const exact = record();
    const partial = record({ id: "bl2", blNumber: "LYBO6010620099", containers: [{ number: "TEMU9", ...board }] });
    expect(pickFieldSearchRecords([partial, exact], "LYBO60106200").map((row) => row.blNumber)).toEqual(["LYBO60106200"]);
    expect(pickFieldSearchRecords([partial, exact], "60106200").map((row) => row.id)).toEqual(["bl1", "bl2"]);
  });
});

describe("field loading search stage messages", () => {
  it("tells Pending Loading that a planned BL is awaiting Gate Out", () => {
    const planned = record({
      fieldLoadings: [{ gateOutAt: null, lines: [{ containerNumber: "TEMU6010620", gateOutAt: null }] }],
    });
    const notices = fieldSearchNotices("LYBO60106200", [planned], view({ tab: "pending" }));
    expect(notices).toHaveLength(1);
    expect(notices[0].lines).toEqual(["OTHER: Ginger BL LYBO60106200 is already processed and awaiting Gate Out confirmation"]);
    expect(notices[0].links[0]).toEqual({ href: "/field-loading?tab=gateout&q=LYBO60106200", label: "Open Awaiting Gate Out" });
    expect(notices[0].red).toBe(false);
  });

  it("uses the client name Ginger when that is the stored client", () => {
    const planned = record({
      officeClient: null,
      officeClientOther: null,
      clientName: "Ginger",
      fieldLoadings: [{ gateOutAt: null, lines: [{ containerNumber: "TEMU6010620" }] }],
    });
    expect(fieldSearchNotices("lybo 60106200", [planned], view())[0].lines[0]).toBe("Ginger BL LYBO60106200 is already processed and awaiting Gate Out confirmation");
  });

  it("says a delivered BL is already out, with the gate-out date", () => {
    const delivered = record({
      fieldLoadings: [{ gateOutAt: new Date("2026-12-20T12:00:00.000Z"), lines: [{ containerNumber: "TEMU6010620", gateOutAt: new Date("2026-12-20T12:00:00.000Z") }] }],
    });
    const notices = fieldSearchNotices("LYBO60106200", [delivered], view({ tab: "pending" }));
    expect(notices[0].lines[0]).toBe("OTHER: Ginger BL LYBO60106200 has already been delivered (gate out confirmed 20/12/2026)");
    expect(fieldContainerStages(delivered)[0].stage).toBe("delivered");
  });

  it("says a ready BL is pending loading when searched from another tab", () => {
    const notices = fieldSearchNotices("LYBO60106200", [record()], view({ tab: "gateout" }));
    expect(notices[0].lines).toEqual(["OTHER: Ginger BL LYBO60106200 is ready and pending loading"]);
    expect(notices[0].links[0].href).toBe("/field-loading?q=LYBO60106200");
  });

  it("writes the missing D.O. or entry in the same words as the page, in red", () => {
    const noDo = record({ issued: false });
    expect(fieldSearchMissingLines(noDo)).toEqual(["BL LYBO60106200 does not have D.O issued yet"]);
    const noDoNotice = fieldSearchNotices("LYBO60106200", [noDo], view({ tab: "pending" }));
    expect(noDoNotice[0].red).toBe(true);
    expect(noDoNotice[0].tone).toBe("missing");
    expect(noDoNotice[0].lines).toEqual(["BL LYBO60106200 does not have D.O issued yet"]);

    const noEntry = record({ entryStatus: "NOT_REGISTERED", officeEntryNumber: "" });
    expect(fieldSearchMissingLines(noEntry)).toEqual(["BL LYBO60106200 does not have entry registered"]);
    expect(fieldSearchNotices("LYBO60106200", [noEntry], view({ tab: "delivered" }))[0].lines).toEqual(["BL LYBO60106200 does not have entry registered"]);

    const neither = record({ issued: false, entryStatus: null, officeEntryNumber: null });
    expect(fieldSearchMissingLines(neither)).toEqual([
      "BL LYBO60106200 does not have D.O issued yet",
      "BL LYBO60106200 does not have entry registered",
    ]);
  });

  it("names the station or client when the current tab has the file but a filter hides it", () => {
    const pending = record();
    const station = fieldSearchNotices("LYBO60106200", [pending], view({ tab: "pending", yard: "port" }));
    expect(station[0].lines[0]).toBe("OTHER: Ginger BL LYBO60106200 is ready and pending loading under MCT");
    const client = fieldSearchNotices("LYBO60106200", [pending], view({ tab: "pending", client: "KAISH" }));
    expect(client[0].lines[0]).toBe("OTHER: Ginger BL LYBO60106200 is ready and pending loading under client OTHER: Ginger");
  });

  it("stays quiet when the current view already shows the BL", () => {
    expect(fieldSearchNotices("LYBO60106200", [record()], view({ shownBlNumbers: ["LYBO60106200"] }))).toEqual([]);
  });

  it("summarises mixed container stages with counts", () => {
    const mixed = record({
      containers: [
        { number: "TEMU1", ...board },
        { number: "TEMU2", ...board },
        { number: "TEMU3", ...board },
        { number: "TEMU4", ...board },
      ],
      fieldLoadings: [{
        gateOutAt: null,
        lines: [
          { containerNumber: "TEMU1", gateOutAt: new Date("2026-12-18T12:00:00.000Z") },
          { containerNumber: "TEMU2", gateOutAt: null },
          { containerNumber: "TEMU3", gateOutAt: null },
          { containerNumber: "TEMU4", gateOutAt: null },
        ],
      }],
    });
    const notices = fieldSearchNotices("LYBO60106200", [mixed], view({ tab: "pending" }));
    expect(notices[0].lines[0]).toBe("OTHER: Ginger BL LYBO60106200: 3 containers awaiting Gate Out, 1 delivered");
    expect(notices[0].links.map((link) => link.label)).toEqual(["Open Awaiting Gate Out", "Open Delivered"]);
  });

  it("says a BL or container was not found, and ignores a consignee name", () => {
    expect(fieldSearchNotices("LYBO00000000", [], view({ q: "LYBO00000000" }))[0].lines).toEqual(["BL LYBO00000000 was not found in the system"]);
    expect(fieldSearchNotices("Ginger Foods", [], view({ q: "Ginger Foods" }))).toEqual([]);
    expect(fieldSearchHref("awaiting", "LYBO60106200")).toBe("/field-loading?tab=awaiting&q=LYBO60106200");
  });
});
