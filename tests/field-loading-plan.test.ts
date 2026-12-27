import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  combinePlanFields,
  planColumnCount,
  planLocationsMixed,
  planPickKey,
  planPicksForRow,
  selectedBlIds,
  selectedPicksForBl,
  selectedPlanPicks,
} from "../src/lib/field-loading-plan";

const fourByTwenty = {
  id: "bl-4x20",
  blNumber: "DEMOBL-4X20",
  locationKey: "port",
  location: "PORT / CNT",
  containers: ["DMOU4100001", "DMOU4100002", "DMOU4100003", "DMOU4100004"],
  containerLabels: ["DMOU4100001 20FT", "DMOU4100002 20FT", "DMOU4100003 20FT", "DMOU4100004 20FT"],
};

const sameYard = {
  id: "bl-port-2",
  blNumber: "DEMOBL-PORT2",
  locationKey: "port",
  location: "PORT / CNT",
  containers: ["DMOU4200001"],
  containerLabels: ["DMOU4200001 40FT"],
};

const otherYard = {
  id: "bl-mct",
  blNumber: "DEMOBL-MCT",
  locationKey: "mct",
  location: "MCT",
  containers: ["DMOU4300001"],
  containerLabels: ["DMOU4300001 20FT"],
};

const loose = {
  id: "bl-loose",
  blNumber: "DEMOBL-LOOSE",
  locationKey: "port",
  location: "PORT / CNT",
  containers: [] as string[],
  containerLabels: [] as string[],
};

describe("pending loading inline plan selection", () => {
  it("opens one line per selected container, including a partial 4x20ft BL and loose cargo", () => {
    expect(planPicksForRow(fourByTwenty)).toHaveLength(4);
    const partial = selectedPicksForBl(fourByTwenty, {
      [planPickKey("bl-4x20", "DMOU4100001")]: true,
      [planPickKey("bl-4x20", "DMOU4100003")]: true,
    });
    expect(partial.map((pick) => pick.container)).toEqual(["DMOU4100001", "DMOU4100003"]);
    expect(planPicksForRow(loose)).toEqual([expect.objectContaining({ container: "", label: "Loose cargo" })]);
    expect(selectedPicksForBl(loose, { [planPickKey("bl-loose", "")]: true })).toHaveLength(1);
  });

  it("keeps an inline save to one BL and combines trucks from every selected BL", () => {
    const selected = {
      [planPickKey("bl-4x20", "DMOU4100001")]: true,
      [planPickKey("bl-4x20", "DMOU4100002")]: true,
      [planPickKey("bl-4x20", "DMOU4100003")]: true,
      [planPickKey("bl-4x20", "DMOU4100004")]: true,
      [planPickKey("bl-port-2", "DMOU4200001")]: true,
    };
    const chosen = selectedPlanPicks([fourByTwenty, sameYard, otherYard], selected);
    expect(selectedBlIds(chosen)).toEqual(["bl-4x20", "bl-port-2"]);
    expect(planLocationsMixed(chosen)).toBe(false);
    expect(planLocationsMixed([...chosen, ...selectedPlanPicks([otherYard], { [planPickKey("bl-mct", "DMOU4300001")]: true })])).toBe(true);

    const firstBl = {
      pick_0: "bl-4x20|DMOU4100001", load_0: "yes", container_0: "DMOU4100001", truckMode_0: "registered", truck_0: "KDA 101A", truckId_0: "t1",
      pick_1: "bl-4x20|DMOU4100002", load_1: "yes", container_1: "DMOU4100002", truckMode_1: "registered", truck_1: "KDA 101A", truckId_1: "t1",
      pick_2: "bl-4x20|DMOU4100003", load_2: "yes", container_2: "DMOU4100003", truckMode_2: "other", truck_2: "KDT 071R", owner_2: "Ali Hauliers",
      pick_3: "bl-4x20|DMOU4100004", load_3: "yes", container_3: "DMOU4100004", truckMode_3: "registered", truck_3: "KDA 202B", truckId_3: "t2",
      loadedOn: "2026-12-27",
      loadedByName: "Hassan Ali",
    };
    const secondBl = {
      pick_0: "bl-port-2|DMOU4200001", load_0: "yes", container_0: "DMOU4200001", truckMode_0: "registered", truck_0: "KDB 303C", truckId_0: "t3",
    };
    const combined = combinePlanFields([firstBl, secondBl], { action: "plan", loadedOn: "2026-12-27", loadedByName: "Hassan Ali", notes: "One gate pass" });
    expect(combined.pick_0).toBe("bl-4x20|DMOU4100001");
    expect(combined.truck_1).toBe("KDA 101A");
    expect(combined.owner_2).toBe("Ali Hauliers");
    expect(combined.pick_4).toBe("bl-port-2|DMOU4200001");
    expect(combined.truck_4).toBe("KDB 303C");
    expect(combined.notes).toBe("One gate pass");
    expect(combined.pick_5).toBeUndefined();
    expect(Object.keys(combined).filter((key) => key.startsWith("pick_"))).toHaveLength(5);
  });

  it("puts the loading form under the selected BL and keeps a sticky combine bar", () => {
    const plan = readFileSync("src/components/field-loading-plan.tsx", "utf8");
    expect(plan).toContain("plan-inline-row");
    expect(plan).toContain("Save loading plan");
    expect(plan).toContain("plan-sticky");
    expect(plan).toContain("Save combined loading plan");
    expect(plan).toContain("Print ${row.blNumber}");
    expect(plan).not.toContain("Tick the containers or BLs to put on this slip.");
    expect(planColumnCount(true)).toBe(12);
    expect(planColumnCount(false)).toBe(11);
  });
});
